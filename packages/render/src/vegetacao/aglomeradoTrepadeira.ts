import type { GeometriaMalhaVegetacao } from './gerador.ts';

/** Aglomerado de folhas da trepadeira: cartões cruzados, com peso de vento nas pontas. Nasce em +X (a normal da face). */
export function malhaAglomeradoTrepadeira(lod: 0 | 1 | 2): GeometriaMalhaVegetacao {
  const cartoes = lod === 0 ? 7 : lod === 1 ? 4 : 2;
  const L = 0.22;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const ww: number[] = [];
  const indices: number[] = [];
  for (let k = 0; k < cartoes; k++) {
    const ang = (k / cartoes) * Math.PI;
    const inc = 0.35 + 0.5 * ((k * 0.618) % 1);
    // Cartão: base na origem do aglomerado, ponta para fora (+X) e para cima/baixo conforme o ângulo.
    const ux = Math.cos(inc);
    const uz = Math.sin(inc) * (k % 2 === 0 ? 1 : -1) * 0.6;
    const vy = Math.cos(ang) * L * 0.5;
    const vz = Math.sin(ang) * L * 0.5;
    const base = positions.length / 3;
    const pts: Array<[number, number, number, number, number, number]> = [
      [0 - 0, -vy, -vz, 0, 0, 0],
      [0, vy, vz, 1, 0, 0],
      [ux * L, vy, vz + uz * L, 1, 1, 1],
      [ux * L, -vy, -vz + uz * L, 0, 1, 1],
    ];
    for (const [x, y, z, u, v, w] of pts) {
      positions.push(x, y, z);
      normals.push(0, 0, 1);
      uvs.push(u, v);
      ww.push(w, w, 0, 0);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const n = positions.length / 3;
  const min: [number, number, number] = [Math.min(...positions.filter((_, i) => i % 3 === 0)), Math.min(...positions.filter((_, i) => i % 3 === 1)), Math.min(...positions.filter((_, i) => i % 3 === 2))];
  const max: [number, number, number] = [Math.max(...positions.filter((_, i) => i % 3 === 0)), Math.max(...positions.filter((_, i) => i % 3 === 1)), Math.max(...positions.filter((_, i) => i % 3 === 2))];
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    windWeights: new Float32Array(ww),
    indices: new Uint32Array(indices),
    groups: [{ start: 0, count: indices.length, slot: 'folha' }],
    vertexCount: n,
    indexCount: indices.length,
    boundsMin: min,
    boundsMax: max,
  };
}
