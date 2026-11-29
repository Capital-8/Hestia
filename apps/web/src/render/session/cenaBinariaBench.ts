/**
 * Harness de comparação JSON inline vs blob binário (`HSR1`) e delta incremental no lado TS.
 * Pode ser executado por testes/scripts quando a medição estiver liberada.
 */

import {
  diffSceneIncremental,
  encodeSceneDeltaBinary,
  encodeSceneSnapshotBinary,
  type SceneEntity,
  type SceneSnapshot,
} from '@hestia/plugin-api';

export interface ResultadoBenchCenaTs {
  entidades: number;
  jsonSnapshotBytes: number;
  binarySnapshotJsonBytes: number;
  binarySnapshotBlobBytes: number;
  binaryEncodeMs: number;
  jsonEncodeMs: number;
  delta1EntidadeJsonBytes: number;
  delta1EntidadeBinarioBytes: number;
}

export function gerarCenaSinteticaTs(entidadesCount: number, trisPorEntidade = 24): SceneSnapshot {
  const vertsPerMesh = trisPorEntidade * 3;
  const templates: Array<{ positions: number[]; normals: number[]; uvs: number[]; indices: number[]; hash: string }> = [];
  for (let t = 0; t < Math.min(20, Math.max(1, entidadesCount)); t++) {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < vertsPerMesh; i++) {
      positions.push(t * 0.1 + (i % 3), Math.floor(i / 3) * 0.25, (i % 2) * 0.5);
      normals.push(0, 0, 1);
      uvs.push((i % 2) * 0.5, (i % 3) * 0.33);
      indices.push(i);
    }
    templates.push({
      positions,
      normals,
      uvs,
      indices,
      hash: `blake3:${t.toString(16).padStart(64, '0')}`,
    });
  }

  const entities: SceneEntity[] = [];
  for (let i = 0; i < entidadesCount; i++) {
    const tpl = templates[i % templates.length]!;
    entities.push({
      id: `ent-${i}`,
      kind: 'wall',
      transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, (i % 32) * 2, Math.floor(i / 32) * 2, 0, 1],
      mesh: {
        vertexCount: vertsPerMesh,
        indexCount: vertsPerMesh,
        positions: tpl.positions,
        normals: tpl.normals,
        uvs: tpl.uvs,
        indices: tpl.indices,
        groups: [{ start: 0, count: vertsPerMesh, materialId: 'mat-base' }],
        hash: tpl.hash,
      },
      visible: true,
    });
  }

  return {
    projectId: 'bench-sintetico',
    projectName: 'Bench',
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    entities,
    materials: [{ id: 'mat-base', name: 'Base', color: '#cccccc', gloss: 0.4, opacity: 1 }],
    textures: [],
    camera: {
      projection: 'perspective',
      position: { x: 10, y: -15, z: 8 },
      target: { x: 5, y: 5, z: 1 },
      up: { x: 0, y: 0, z: 1 },
      fovY: 0.9,
      orthoHeight: 0,
      near: 0.1,
      far: 1000,
    },
    overrides: {},
  };
}

export function medirSerializacaoCenaTs(entidadesCount: number): ResultadoBenchCenaTs {
  const cena = gerarCenaSinteticaTs(entidadesCount);
  const t0 = performance.now();
  const jsonStr = JSON.stringify({ t: 'scene.snapshot', snapshot: cena });
  const t1 = performance.now();
  const binSnap = encodeSceneSnapshotBinary(cena);
  const binJsonStr = JSON.stringify(binSnap.message);
  const t2 = performance.now();

  const editada: SceneSnapshot = {
    ...cena,
    revision: 2,
    entities: cena.entities.map((e, idx) =>
      idx === 0 ? { ...e, transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 42, 0, 0, 1] } : e,
    ),
  };
  const ops = diffSceneIncremental(cena, editada);
  const delta = { baseRevision: 1, revision: 2, ops };
  const deltaJsonBytes = JSON.stringify({ t: 'scene.delta', delta }).length;
  const deltaBin = encodeSceneDeltaBinary(delta, new Set(binSnap.packedHashes));
  const deltaBinBytes = JSON.stringify(deltaBin.message).length + deltaBin.frames.reduce((s, f) => s + f.byteLength, 0);

  return {
    entidades: entidadesCount,
    jsonSnapshotBytes: jsonStr.length,
    binarySnapshotJsonBytes: binJsonStr.length,
    binarySnapshotBlobBytes: binSnap.blobBytes,
    jsonEncodeMs: t1 - t0,
    binaryEncodeMs: t2 - t1,
    delta1EntidadeJsonBytes: deltaJsonBytes,
    delta1EntidadeBinarioBytes: deltaBinBytes,
  };
}
