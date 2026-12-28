/* eslint-disable max-lines -- codec binário HSR1 completo (síncrono e assíncrono em fatias curtas com cache por referência). */
/**
 * Codec binário de cena (`PROTOCOLO §1.4/§1.5`, `CONTRATO-CENA §3.3`):
 * empacota malhas (`f32x3`/`f32x2`/`u32`) em um blob contínuo alinhado a 16 bytes e fragmenta em
 * quadros binários `HSR1` de 32 B + payload para envio por WebSocket sem serializar vértices em JSON.
 */

import { blake3Hex, blake3HexAsync } from './renderHash.ts';
import { escreverPlanosNoBlob, packMeshesBlob, planejarMeshesBlob, projectEntitiesBinary, type PlannedMesh } from './renderSceneBinaryMalha.ts';
import type { SceneElement } from './renderProtocol.ts';
import type {
  SceneDelta,
  SceneEntity,
  SceneMesh,
  SceneOp,
  SceneSnapshot,
} from './scene.ts';

export const BLOB_HEADER_LEN = 32;
export const BLOB_MAGIC = 'HSR1';
export const BLOB_VERSION = 1;
export const BLOB_KIND_SCENE = 1;
export const BLOB_KIND_PREVIEW = 2;
export const BLOB_FLAG_LAST_CHUNK = 1;
export const DEFAULT_BLOB_CHUNK_BYTES = 4 * 1024 * 1024;
export const MAX_BLOB_CHUNK_BYTES = 16 * 1024 * 1024;

export interface RenderBlobManifest {
  id: number;
  kind: 'mesh';
  byteLength: number;
  chunks: number;
  hash: string;
}

export interface BlobHeaderData {
  version: number;
  kind: number;
  flags: number;
  seq: number;
  blobId: number;
  chunkIndex: number;
  chunkCount: number;
  payloadLen: number;
}

export interface BinaryEncodeResult<M> {
  message: M;
  frames: Uint8Array[];
  packedHashes: string[];
  blobBytes: number;
}

export function encodeBlobHeader(h: BlobHeaderData): Uint8Array {
  const out = new Uint8Array(BLOB_HEADER_LEN);
  const view = new DataView(out.buffer);
  out[0] = 0x48; // 'H'
  out[1] = 0x53; // 'S'
  out[2] = 0x52; // 'R'
  out[3] = 0x31; // '1'
  out[4] = h.version & 0xff;
  out[5] = h.kind & 0xff;
  view.setUint16(6, h.flags & 0xffff, true);
  view.setUint32(8, h.seq >>> 0, true);
  view.setUint32(12, h.blobId >>> 0, true);
  view.setUint32(16, h.chunkIndex >>> 0, true);
  view.setUint32(20, h.chunkCount >>> 0, true);
  view.setUint32(24, h.payloadLen >>> 0, true);
  view.setUint32(28, 0, true);
  return out;
}

export function decodeBlobHeader(frame: Uint8Array): { header: BlobHeaderData; payload: Uint8Array } {
  if (frame.byteLength < BLOB_HEADER_LEN) {
    throw new Error(`quadro HSR1 curto: ${frame.byteLength} bytes`);
  }
  if (frame[0] !== 0x48 || frame[1] !== 0x53 || frame[2] !== 0x52 || frame[3] !== 0x31) {
    throw new Error('cabeçalho binário inválido (magic !== HSR1)');
  }
  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  const version = frame[4]!;
  if (version !== BLOB_VERSION) throw new Error(`versão HSR1 não suportada: ${version}`);
  const payloadLen = view.getUint32(24, true);
  if (payloadLen !== frame.byteLength - BLOB_HEADER_LEN) {
    throw new Error(`payloadLen divergente: declarado ${payloadLen}, real ${frame.byteLength - BLOB_HEADER_LEN}`);
  }
  return {
    header: {
      version,
      kind: frame[5]!,
      flags: view.getUint16(6, true),
      seq: view.getUint32(8, true),
      blobId: view.getUint32(12, true),
      chunkIndex: view.getUint32(16, true),
      chunkCount: view.getUint32(20, true),
      payloadLen,
    },
    payload: frame.subarray(BLOB_HEADER_LEN),
  };
}

/** Atualiza o `seq` (offset 8..12 little-endian) depois que o envelope JSON recebeu o número final. */
export function patchBlobHeaderSeq(frame: Uint8Array, seq: number): void {
  if (frame.byteLength < BLOB_HEADER_LEN) throw new Error('quadro binário curto para patch de seq');
  const view = new DataView(frame.buffer, frame.byteOffset, BLOB_HEADER_LEN);
  view.setUint32(8, seq >>> 0, true);
}

export function chunkBinaryBlob(
  blobId: number,
  bytes: Uint8Array,
  seq = 0,
  chunkSize = DEFAULT_BLOB_CHUNK_BYTES,
): { manifest: RenderBlobManifest; frames: Uint8Array[] } {
  if (bytes.byteLength === 0) throw new Error('blob vazio não pode ser fragmentado');
  const capped = Math.max(1, Math.min(chunkSize, MAX_BLOB_CHUNK_BYTES));
  const chunkCount = Math.ceil(bytes.byteLength / capped);
  const hash = `blake3:${blake3Hex(bytes)}`;
  const frames: Uint8Array[] = [];
  for (let i = 0; i < chunkCount; i++) {
    const start = i * capped;
    const end = Math.min(bytes.byteLength, start + capped);
    const payload = bytes.subarray(start, end);
    const frame = new Uint8Array(BLOB_HEADER_LEN + payload.byteLength);
    frame.set(
      encodeBlobHeader({
        version: BLOB_VERSION,
        kind: BLOB_KIND_SCENE,
        flags: i + 1 === chunkCount ? BLOB_FLAG_LAST_CHUNK : 0,
        seq,
        blobId,
        chunkIndex: i,
        chunkCount,
        payloadLen: payload.byteLength,
      }),
      0,
    );
    frame.set(payload, BLOB_HEADER_LEN);
    frames.push(frame);
  }
  return {
    manifest: { id: blobId, kind: 'mesh', byteLength: bytes.byteLength, chunks: chunkCount, hash },
    frames,
  };
}

export function reassembleBinaryBlob(frames: readonly Uint8Array[], manifest: RenderBlobManifest): Uint8Array {
  if (frames.length !== manifest.chunks) {
    throw new Error(`chunks recebidos (${frames.length}) != manifesto (${manifest.chunks})`);
  }
  const out = new Uint8Array(manifest.byteLength);
  let cursor = 0;
  for (let i = 0; i < frames.length; i++) {
    const { header, payload } = decodeBlobHeader(frames[i]!);
    if (header.kind !== BLOB_KIND_SCENE || header.blobId !== manifest.id || header.chunkIndex !== i || header.chunkCount !== manifest.chunks) {
      throw new Error(`chunk ${i} inconsistente com manifesto blobId=${manifest.id}`);
    }
    const isLast = (header.flags & BLOB_FLAG_LAST_CHUNK) !== 0;
    if (isLast !== (i + 1 === manifest.chunks)) {
      throw new Error(`flag LAST_CHUNK inconsistente no chunk ${i}`);
    }
    if (cursor + payload.byteLength > out.byteLength) throw new Error('blob excedeu byteLength declarado');
    out.set(payload, cursor);
    cursor += payload.byteLength;
  }
  if (cursor !== out.byteLength) throw new Error(`blob incompleto: ${cursor} != ${out.byteLength}`);
  const actualHash = `blake3:${blake3Hex(out)}`;
  if (actualHash !== manifest.hash) throw new Error(`hash BLAKE3 divergente: esperado ${manifest.hash}, obtido ${actualHash}`);
  return out;
}

/** Cache de empacotamento binário do snapshot por identidade do array `entities` (reutilizado em reaberturas). */
interface CacheSnapshotBinario {
  blob: Uint8Array | null;
  blobBytes: number;
  packedHashes: string[];
  manifest?: RenderBlobManifest;
  frames: Uint8Array[];
  projectedEntities: SceneEntity[];
}
const cacheSnapshotBinario = new WeakMap<readonly SceneEntity[], CacheSnapshotBinario>();

export function encodeSceneSnapshotBinary(
  snapshot: SceneSnapshot,
  knownHashes: ReadonlySet<string> = new Set(),
  opts: { seq?: number; chunkBytes?: number } = {},
): BinaryEncodeResult<{ t: 'scene.snapshot'; snapshot: SceneSnapshot; blobs?: RenderBlobManifest[] }> {
  const podeCachear = knownHashes.size === 0 && opts.chunkBytes === undefined;
  if (podeCachear) {
    const cached = cacheSnapshotBinario.get(snapshot.entities);
    if (cached) {
      const seq = opts.seq ?? 0;
      const frames = cached.frames.map((f) => {
        const copia = f.slice();
        if (seq !== 0) patchBlobHeaderSeq(copia, seq);
        return copia;
      });
      return {
        message: cached.manifest
          ? { t: 'scene.snapshot', snapshot: { ...snapshot, entities: cached.projectedEntities }, blobs: [cached.manifest] }
          : { t: 'scene.snapshot', snapshot: { ...snapshot, entities: cached.projectedEntities } },
        frames,
        packedHashes: cached.packedHashes,
        blobBytes: cached.blobBytes,
      };
    }
  }
  const meshes = snapshot.entities.flatMap((e) => (e.mesh ? [e.mesh] : []));
  const { packedByHash, blob } = packMeshesBlob(meshes, knownHashes);
  const packedHashes = [...packedByHash.keys()];
  if (!blob) {
    const entities = projectEntitiesBinary(snapshot.entities, knownHashes, packedByHash, 0, 1);
    if (podeCachear) {
      cacheSnapshotBinario.set(snapshot.entities, { blob: null, blobBytes: 0, packedHashes, frames: [], projectedEntities: entities });
    }
    return {
      message: { t: 'scene.snapshot', snapshot: { ...snapshot, entities } },
      frames: [],
      packedHashes,
      blobBytes: 0,
    };
  }
  const { manifest, frames } = chunkBinaryBlob(1, blob, opts.seq ?? 0, opts.chunkBytes);
  const entities = projectEntitiesBinary(snapshot.entities, knownHashes, packedByHash, blob.byteLength, 1);
  if (podeCachear) {
    cacheSnapshotBinario.set(snapshot.entities, {
      blob,
      blobBytes: blob.byteLength,
      packedHashes,
      manifest,
      frames: frames.map((f) => f.slice()),
      projectedEntities: entities,
    });
  }
  return {
    message: { t: 'scene.snapshot', snapshot: { ...snapshot, entities }, blobs: [manifest] },
    frames,
    packedHashes,
    blobBytes: blob.byteLength,
  };
}

/**
 * Mesma saída bit a bit de `encodeSceneSnapshotBinary`, cedendo a thread principal em fatias curtas
 * ao empacotar malhas e calcular o hash do blob para evitar bloqueios >50 ms na abertura fria.
 */
export async function encodeSceneSnapshotBinaryAsync(
  snapshot: SceneSnapshot,
  knownHashes: ReadonlySet<string> = new Set(),
  opts: { seq?: number; chunkBytes?: number } = {},
): Promise<BinaryEncodeResult<{ t: 'scene.snapshot'; snapshot: SceneSnapshot; blobs?: RenderBlobManifest[] }>> {
  const podeCachear = knownHashes.size === 0 && opts.chunkBytes === undefined;
  if (podeCachear) {
    const cached = cacheSnapshotBinario.get(snapshot.entities);
    if (cached) {
      const seq = opts.seq ?? 0;
      const frames = cached.frames.map((f) => {
        const copia = f.slice();
        if (seq !== 0) patchBlobHeaderSeq(copia, seq);
        return copia;
      });
      return {
        message: cached.manifest
          ? { t: 'scene.snapshot', snapshot: { ...snapshot, entities: cached.projectedEntities }, blobs: [cached.manifest] }
          : { t: 'scene.snapshot', snapshot: { ...snapshot, entities: cached.projectedEntities } },
        frames,
        packedHashes: cached.packedHashes,
        blobBytes: cached.blobBytes,
      };
    }
  }
  const meshes = snapshot.entities.flatMap((e) => (e.mesh ? [e.mesh] : []));
  const { plans, cursor } = planejarMeshesBlob(meshes, knownHashes);
  if (plans.length === 0 || cursor === 0) {
    const entities = projectEntitiesBinary(snapshot.entities, knownHashes, new Map(), 0, 1);
    if (podeCachear) {
      cacheSnapshotBinario.set(snapshot.entities, { blob: null, blobBytes: 0, packedHashes: [], frames: [], projectedEntities: entities });
    }
    return {
      message: { t: 'scene.snapshot', snapshot: { ...snapshot, entities } },
      frames: [],
      packedHashes: [],
      blobBytes: 0,
    };
  }
  const blob = new Uint8Array(cursor);
  const packedByHash = new Map<string, PlannedMesh>();
  const agora = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let fatiaInicio = agora();
  for (let i = 0; i < plans.length; i++) {
    escreverPlanosNoBlob(plans, blob, packedByHash, i, i + 1);
    if (i + 1 < plans.length && agora() - fatiaInicio >= 12) {
      await new Promise<void>((r) => setTimeout(r, 0));
      fatiaInicio = agora();
    }
  }
  const packedHashes = [...packedByHash.keys()];
  const hash = `blake3:${await blake3HexAsync(blob)}`;
  const capped = Math.max(1, Math.min(opts.chunkBytes ?? DEFAULT_BLOB_CHUNK_BYTES, MAX_BLOB_CHUNK_BYTES));
  const chunkCount = Math.ceil(blob.byteLength / capped);
  const seq = opts.seq ?? 0;
  const frames: Uint8Array[] = [];
  for (let i = 0; i < chunkCount; i++) {
    const start = i * capped;
    const end = Math.min(blob.byteLength, start + capped);
    const payload = blob.subarray(start, end);
    const frame = new Uint8Array(BLOB_HEADER_LEN + payload.byteLength);
    frame.set(
      encodeBlobHeader({
        version: BLOB_VERSION,
        kind: BLOB_KIND_SCENE,
        flags: i + 1 === chunkCount ? BLOB_FLAG_LAST_CHUNK : 0,
        seq,
        blobId: 1,
        chunkIndex: i,
        chunkCount,
        payloadLen: payload.byteLength,
      }),
      0,
    );
    frame.set(payload, BLOB_HEADER_LEN);
    frames.push(frame);
  }
  const manifest: RenderBlobManifest = { id: 1, kind: 'mesh', byteLength: blob.byteLength, chunks: chunkCount, hash };
  const entities = projectEntitiesBinary(snapshot.entities, knownHashes, packedByHash, blob.byteLength, 1);
  if (podeCachear) {
    cacheSnapshotBinario.set(snapshot.entities, {
      blob,
      blobBytes: blob.byteLength,
      packedHashes,
      manifest,
      frames: frames.map((f) => f.slice()),
      projectedEntities: entities,
    });
  }
  return {
    message: { t: 'scene.snapshot', snapshot: { ...snapshot, entities }, blobs: [manifest] },
    frames,
    packedHashes,
    blobBytes: blob.byteLength,
  };
}

export function encodeSceneDeltaBinary(
  delta: SceneDelta,
  knownHashes: ReadonlySet<string>,
  opts: { seq?: number; chunkBytes?: number } = {},
): BinaryEncodeResult<{ t: 'scene.delta'; delta: SceneDelta; blobs?: RenderBlobManifest[] }> {
  const meshes: SceneMesh[] = [];
  for (const op of delta.ops) {
    if ((op.op === 'entity.add' || op.op === 'entity.update') && op.entity.mesh) {
      meshes.push(op.entity.mesh);
    }
  }
  const { packedByHash, blob } = packMeshesBlob(meshes, knownHashes);
  const packedHashes = [...packedByHash.keys()];
  const emitted = new Set<string>(knownHashes);
  const ops: SceneOp[] = delta.ops.map((op) => {
    if (op.op !== 'entity.add' && op.op !== 'entity.update') return op;
    const projected = projectEntitiesBinary([op.entity], emitted, packedByHash, blob?.byteLength ?? 0, 1)[0]!;
    if (projected.mesh?.binary) emitted.add(projected.mesh.hash);
    return { op: op.op, entity: projected };
  });
  if (!blob) {
    return {
      message: { t: 'scene.delta', delta: { ...delta, ops } },
      frames: [],
      packedHashes,
      blobBytes: 0,
    };
  }
  const { manifest, frames } = chunkBinaryBlob(1, blob, opts.seq ?? 0, opts.chunkBytes);
  return {
    message: { t: 'scene.delta', delta: { ...delta, ops }, blobs: [manifest] },
    frames,
    packedHashes,
    blobBytes: blob.byteLength,
  };
}

/**
 * Empacota `scene.delta` v2 (`sceneRevision/upserts/removes`) no mesmo blob `HSR1`: só as
 * entidades dos `upserts` carregam malha; material, textura e luz passam como estão. Malha já
 * conhecida (`knownHashes`) vira `shared`, sem reenvio.
 */
export function encodeSceneDeltaV2Binary(
  delta: { sceneRevision: number; upserts: SceneElement[]; removes: string[] },
  knownHashes: ReadonlySet<string> = new Set(),
  opts: { seq?: number; chunkBytes?: number } = {},
): BinaryEncodeResult<{ t: 'scene.delta'; sceneRevision: number; upserts: SceneElement[]; removes: string[]; blobs?: RenderBlobManifest[] }> {
  const isEntity = (element: SceneElement): element is SceneEntity => 'transform' in element && 'kind' in element;
  const meshes: SceneMesh[] = delta.upserts.flatMap((element) => (isEntity(element) && element.mesh ? [element.mesh] : []));
  const { packedByHash, blob } = packMeshesBlob(meshes, knownHashes);
  const packedHashes = [...packedByHash.keys()];
  const emitted = new Set<string>(knownHashes);
  const upserts = delta.upserts.map((element) => {
    if (!isEntity(element) || !element.mesh) return element;
    const projected = projectEntitiesBinary([element], emitted, packedByHash, blob?.byteLength ?? 0, 1)[0]!;
    if (projected.mesh?.binary) emitted.add(projected.mesh.hash);
    return projected;
  });
  if (!blob) {
    return {
      message: { t: 'scene.delta', sceneRevision: delta.sceneRevision, upserts, removes: delta.removes },
      frames: [],
      packedHashes,
      blobBytes: 0,
    };
  }
  const { manifest, frames } = chunkBinaryBlob(1, blob, opts.seq ?? 0, opts.chunkBytes);
  return {
    message: { t: 'scene.delta', sceneRevision: delta.sceneRevision, upserts, removes: delta.removes, blobs: [manifest] },
    frames,
    packedHashes,
    blobBytes: blob.byteLength,
  };
}

/** Decodifica malhas `mesh.binary` a partir dos blobs remontados (paridade CPU em TS). */
export function decodeBinaryMeshesFromBlob(entities: readonly SceneEntity[], blobs: ReadonlyMap<number, Uint8Array>): SceneEntity[] {
  const byHash = new Map<string, SceneMesh>();
  return entities.map((entity) => {
    const mesh = entity.mesh;
    if (!mesh) return entity;
    if (mesh.shared) {
      const base = byHash.get(mesh.hash);
      return base ? { ...entity, mesh: { ...base, groups: mesh.groups } } : entity;
    }
    const bin = mesh.binary;
    if (!bin) {
      byHash.set(mesh.hash, mesh);
      return entity;
    }
    const raw = blobs.get(bin.blobId);
    if (!raw || raw.byteLength < bin.byteLength) throw new Error(`blob ${bin.blobId} ausente ou curto`);
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const readF32 = (offset: number, len: number): number[] => {
      const out = new Array<number>(len);
      for (let i = 0; i < len; i++) out[i] = view.getFloat32(offset + i * 4, true);
      return out;
    };
    const posDecl = bin.layout.positions;
    if (!posDecl || !bin.layout.indices) throw new Error('mesh.binary sem positions/indices');
    const positions = readF32(posDecl.offset, mesh.vertexCount * 3);
    const normals = bin.layout.normals ? readF32(bin.layout.normals.offset, mesh.vertexCount * 3) : undefined;
    const uvs = bin.layout.uvs ? readF32(bin.layout.uvs.offset, mesh.vertexCount * 2) : undefined;
    const windWeights = bin.layout.windWeights ? readF32(bin.layout.windWeights.offset, mesh.vertexCount * 4) : undefined;
    const indices = new Array<number>(mesh.indexCount);
    for (let i = 0; i < mesh.indexCount; i++) indices[i] = view.getUint32(bin.layout.indices.offset + i * 4, true);
    const decoded: SceneMesh = {
      vertexCount: mesh.vertexCount,
      indexCount: mesh.indexCount,
      positions,
      ...(normals ? { normals } : {}),
      ...(uvs ? { uvs } : {}),
      ...(windWeights ? { windWeights } : {}),
      indices,
      groups: mesh.groups,
      hash: mesh.hash,
    };
    byHash.set(mesh.hash, decoded);
    return { ...entity, mesh: decoded };
  });
}
