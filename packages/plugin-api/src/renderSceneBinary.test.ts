import { describe, expect, it } from 'vitest';
import {
  BLOB_FLAG_LAST_CHUNK,
  BLOB_HEADER_LEN,
  BLOB_KIND_SCENE,
  BLOB_VERSION,
  chunkBinaryBlob,
  decodeBinaryMeshesFromBlob,
  decodeBlobHeader,
  encodeBlobHeader,
  encodeSceneDeltaBinary,
  encodeSceneSnapshotBinary,
  patchBlobHeaderSeq,
  reassembleBinaryBlob,
} from './renderSceneBinary.ts';
import { blake3Hex } from './renderHash.ts';
import { diffSceneIncremental } from './sceneSync.ts';
import type { SceneEntity, SceneMesh, SceneSnapshot } from './scene.ts';

function sampleMesh(offsetX: number, hashChar: string): SceneMesh {
  return {
    vertexCount: 3,
    indexCount: 3,
    positions: [offsetX, 0, 0, offsetX + 1, 0, 0, offsetX, 1, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
    uvs: [0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
    groups: [{ start: 0, count: 3, materialId: 'mat-1' }],
    hash: `blake3:${hashChar.repeat(64)}`,
  };
}

function sampleSnapshot(revision = 1, entities: SceneEntity[] = []): SceneSnapshot {
  return {
    projectId: 'proj-bin',
    projectName: 'Binario',
    revision,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    entities,
    materials: [{ id: 'mat-1', name: 'M1', color: '#cccccc', gloss: 0.3, opacity: 1 }],
    textures: [{ id: 'tex-1', uri: 'local://t1.png', hash: `blake3:${'1'.repeat(64)}`, mime: 'image/png' }],
    camera: {
      projection: 'perspective',
      position: { x: 4, y: -6, z: 3 },
      target: { x: 0, y: 0, z: 0 },
      up: { x: 0, y: 0, z: 1 },
      fovY: 0.9,
      orthoHeight: 0,
      near: 0.1,
      far: 500,
    },
    overrides: {},
  };
}

describe('renderSceneBinary (HSR1)', () => {
  it('codifica, patcheia seq e remonta chunks com verificação BLAKE3', () => {
    const rawHeader = encodeBlobHeader({
      version: BLOB_VERSION,
      kind: BLOB_KIND_SCENE,
      flags: BLOB_FLAG_LAST_CHUNK,
      seq: 0,
      blobId: 1,
      chunkIndex: 0,
      chunkCount: 1,
      payloadLen: 0,
    });
    expect(rawHeader.byteLength).toBe(BLOB_HEADER_LEN);
    patchBlobHeaderSeq(rawHeader, 42);
    expect(decodeBlobHeader(rawHeader).header.seq).toBe(42);

    const payload = new Uint8Array(128);
    for (let i = 0; i < payload.length; i++) payload[i] = i & 0xff;
    const { manifest, frames } = chunkBinaryBlob(1, payload, 7, 50);
    expect(manifest.chunks).toBe(3);
    expect(frames).toHaveLength(3);
    expect(manifest.hash).toBe(`blake3:${blake3Hex(payload)}`);

    const rebuilt = reassembleBinaryBlob(frames, manifest);
    expect(rebuilt).toEqual(payload);

    const corrupted = new Uint8Array(frames[1]!);
    corrupted[BLOB_HEADER_LEN + 2] = (corrupted[BLOB_HEADER_LEN + 2] ?? 0) ^ 0xff;
    expect(() => reassembleBinaryBlob([frames[0]!, corrupted, frames[2]!], manifest)).toThrow(/BLAKE3/);
  });

  it('empacota múltiplas malhas em blob único alinhado e deduplica por hash conhecido', () => {
    const hA = 'a';
    const hB = 'b';
    const snap = sampleSnapshot(1, [
      { id: 'e1', kind: 'wall', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], mesh: sampleMesh(0, hA), visible: true },
      { id: 'e2', kind: 'wall', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1], mesh: sampleMesh(0, hA), visible: true },
      { id: 'e3', kind: 'slab', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], mesh: sampleMesh(5, hB), visible: true },
    ]);

    const encoded = encodeSceneSnapshotBinary(snap, new Set(), { seq: 2 });
    expect(encoded.packedHashes).toEqual([`blake3:${hA.repeat(64)}`, `blake3:${hB.repeat(64)}`]);
    expect(encoded.message.blobs).toHaveLength(1);
    expect(encoded.frames).toHaveLength(1);
    const e1 = encoded.message.snapshot.entities[0]!;
    const e2 = encoded.message.snapshot.entities[1]!;
    expect(e1.mesh?.positions).toEqual([]);
    expect(e1.mesh?.binary?.blobId).toBe(1);
    expect((e1.mesh?.binary?.layout?.positions?.offset ?? -1) % 16).toBe(0);
    expect(e2.mesh?.shared).toBe(true);
    expect(e2.mesh?.binary).toBeUndefined();

    const rawBlob = reassembleBinaryBlob(encoded.frames, encoded.message.blobs![0]!);
    const decoded = decodeBinaryMeshesFromBlob(encoded.message.snapshot.entities, new Map([[1, rawBlob]]));
    expect(decoded[0]!.mesh?.positions).toEqual(sampleMesh(0, hA).positions);
    expect(decoded[1]!.mesh?.positions).toEqual(sampleMesh(0, hA).positions);
    expect(decoded[2]!.mesh?.uvs).toEqual(sampleMesh(5, hB).uvs);

    // Segundo delta usando conhecido=hA emite `shared: true` e zero blobs quando só usa hA.
    const deltaEncoded = encodeSceneDeltaBinary(
      {
        baseRevision: 1,
        revision: 2,
        ops: [{ op: 'entity.add', entity: { ...snap.entities[0]!, id: 'e4' } }],
      },
      new Set(encoded.packedHashes),
    );
    expect(deltaEncoded.frames).toHaveLength(0);
    expect(deltaEncoded.message.blobs).toBeUndefined();
    const op = deltaEncoded.message.delta.ops[0]!;
    expect(op.op).toBe('entity.add');
    if (op.op === 'entity.add') expect(op.entity.mesh?.shared).toBe(true);
  });

  it('diffSceneIncremental emite ops em ordem de dependência válida para o Rust', () => {
    const prev = sampleSnapshot(1, [
      { id: 'e1', kind: 'wall', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], mesh: sampleMesh(0, 'a'), visible: true },
    ]);
    const next: SceneSnapshot = {
      ...prev,
      revision: 2,
      textures: [{ id: 'tex-1', uri: 'local://t1b.png', hash: `blake3:${'2'.repeat(64)}`, mime: 'image/png' }, { id: 'tex-2', uri: 'local://t2.png', hash: `blake3:${'3'.repeat(64)}`, mime: 'image/png' }],
      materials: [
        { id: 'mat-1', name: 'M1', color: '#ff0000', gloss: 0.4, opacity: 1 },
        { id: 'mat-2', name: 'M2', color: '#00ff00', gloss: 0.5, opacity: 1 },
      ],
      entities: [
        { id: 'e2', kind: 'wall', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1], mesh: sampleMesh(1, 'c'), visible: true },
      ],
    };
    const ops = diffSceneIncremental(prev, next).map((o) => o.op);
    const firstEntityAdd = ops.indexOf('entity.add');
    const matAdd = ops.indexOf('material.add');
    const texUpdate = ops.indexOf('texture.update');
    expect(texUpdate).toBeGreaterThanOrEqual(0);
    expect(texUpdate).toBeLessThan(matAdd);
    expect(matAdd).toBeLessThan(firstEntityAdd);
  });
});
