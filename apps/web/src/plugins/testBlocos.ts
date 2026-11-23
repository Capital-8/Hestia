/** Fixtures dos testes de blocos (W9): PNG 2×2 gerado em memória e cubo de 1 m com UVs. Só testes importam este arquivo. */
import { deflateSync } from 'node:zlib';
import type { FurnitureImportInput } from '@hestia/model';

const CRC = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(tipo: string, dados: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + dados.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, dados.length);
  for (let i = 0; i < 4; i++) out[4 + i] = tipo.charCodeAt(i);
  out.set(dados, 8);
  view.setUint32(8 + dados.length, crc32(out.subarray(4, 8 + dados.length)));
  return out;
}

/** PNG 2×2 RGBA: `a`/`b` (padrão vermelho/azul) na linha de cima, `b`/`a` na de baixo. */
export function png2x2(a: number[] = [255, 0, 0, 255], b: number[] = [0, 0, 255, 255]): Uint8Array {
  const vermelho = a;
  const azul = b;
  const linhas = [[0, ...vermelho, ...azul], [0, ...azul, ...vermelho]].flat();
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, 2);
  v.setUint32(4, 2);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const partes = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Uint8Array.from(linhas))), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of partes) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Cubo de 1 m (24 vértices, 4 por face) com UV (0,0)(1,0)(1,1)(0,1) por face, em repetições da textura. */
export function cubo(): FurnitureImportInput['defs'][number] {
  const faces: Array<{ n: number[]; q: number[][] }> = [
    { n: [0, 0, -1], q: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
    { n: [0, 0, 1], q: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
    { n: [0, -1, 0], q: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
    { n: [0, 1, 0], q: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
    { n: [-1, 0, 0], q: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
    { n: [1, 0, 0], q: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  ];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  faces.forEach((f, i) => {
    f.q.forEach((p, k) => {
      positions.push(...p);
      normals.push(...f.n);
      uvs.push(k === 0 || k === 3 ? 0 : 1, k === 0 || k === 1 ? 0 : 1);
    });
    indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  return {
    id: 'cubo',
    name: 'Cubo',
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    uvs: Float32Array.from(uvs),
    indices: Uint32Array.from(indices),
    groups: [{ start: 0, count: 36, materialIndex: 0 }],
  };
}

