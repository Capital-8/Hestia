/**
 * Hash de malha do contrato de cena (`CONTRATO-CENA §5.1`): BLAKE3 do fluxo canônico `HSM1`,
 * prefixado com `blake3:`. É o **mesmo** cálculo de `render_core::hash::mesh_hash`; o teste de
 * paridade usa o triângulo de `render-core/tests/hash.rs`.
 *
 * O fluxo é binário little-endian, sem texto: `HSM1`, versão, contagens, flags, posições,
 * normais/UVs quando presentes, índices u32 e os grupos (start, count, materialId). Mesma
 * geometria ⇒ mesmo hash, inline ou blob.
 */

import { blake3Hex } from './blake3.ts';

/** Versão do fluxo (`MESH_HASH_VERSION` do Rust). */
export const MESH_HASH_VERSION = 1;

export interface MeshHashGroup {
  start: number;
  count: number;
  materialId?: string | null;
}

export interface MeshHashInput {
  positions: ArrayLike<number>;
  /** Normais opcionais; lista vazia = ausente (flag). */
  normals?: ArrayLike<number> | null;
  /** UVs opcionais; lista vazia = ausente (flag). */
  uvs?: ArrayLike<number> | null;
  indices: ArrayLike<number>;
  groups: readonly MeshHashGroup[];
}

const encoder = new TextEncoder();
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/** `blake3:<64 hex>` do fluxo `HSM1` da malha. */
export function meshHashOf(mesh: MeshHashInput): string {
  const positions = mesh.positions;
  const indices = mesh.indices;
  const normals = mesh.normals ?? null;
  const uvs = mesh.uvs ?? null;
  const groups = mesh.groups;
  const vertexCount = positions.length / 3;
  const indexCount = indices.length;
  const hasNormals = normals !== null && normals.length > 0;
  const hasUvs = uvs !== null && uvs.length > 0;
  const hasGroups = groups.length > 0;

  const groupEntries = groups.map((g) => {
    const id = encoder.encode(g.materialId ?? '');
    const recordLen = 4 + 4 + 2 + id.length;
    const pad = (4 - (recordLen % 4)) % 4;
    return { group: g, id, pad, size: recordLen + pad };
  });

  const size =
    4 +
    7 * 4 +
    positions.length * 4 +
    (hasNormals ? normals.length * 4 : 0) +
    (hasUvs ? uvs.length * 4 : 0) +
    indices.length * 4 +
    groupEntries.reduce((sum, entry) => sum + entry.size, 0);

  const buffer = new Uint8Array(size);
  const view = new DataView(buffer.buffer);
  let offset = 0;

  buffer.set(encoder.encode('HSM1'), offset);
  offset += 4;
  const u32 = (value: number): void => {
    view.setUint32(offset, value >>> 0, true);
    offset += 4;
  };
  const u16 = (value: number): void => {
    view.setUint16(offset, value & 0xffff, true);
    offset += 2;
  };
  const f32 = (value: number): void => {
    view.setFloat32(offset, value, true);
    offset += 4;
  };

  u32(MESH_HASH_VERSION);
  u32(vertexCount);
  u32(indexCount);
  u32((hasNormals ? 1 : 0) | (hasUvs ? 1 << 1 : 0) | (hasGroups ? 1 << 2 : 0));
  u32(groups.length);
  u32(0); // indexType = u32
  u32(0); // reservado

  const escreverF32 = (src: ArrayLike<number>): void => {
    if (LITTLE_ENDIAN && (offset & 3) === 0 && src.length > 0) {
      new Float32Array(buffer.buffer, buffer.byteOffset + offset, src.length).set(src);
      offset += src.length * 4;
      return;
    }
    for (let i = 0; i < src.length; i += 1) f32(src[i]!);
  };
  const escreverU32 = (src: ArrayLike<number>): void => {
    if (LITTLE_ENDIAN && (offset & 3) === 0 && src.length > 0) {
      new Uint32Array(buffer.buffer, buffer.byteOffset + offset, src.length).set(src);
      offset += src.length * 4;
      return;
    }
    for (let i = 0; i < src.length; i += 1) u32(src[i]!);
  };

  escreverF32(positions);
  if (hasNormals) escreverF32(normals);
  if (hasUvs) escreverF32(uvs);
  escreverU32(indices);

  for (const { group, id, pad } of groupEntries) {
    u32(group.start);
    u32(group.count);
    u16(id.length);
    buffer.set(id, offset);
    offset += id.length + pad; // o padding já é zero no buffer
  }

  return `blake3:${blake3Hex(buffer)}`;
}
