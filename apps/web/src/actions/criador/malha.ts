/**
 * Geometria da conferência e do "encostar na superfície": triângulos em mm numa grade em planta, com arrays planos
 * tipados (zero alocação em laços quentes), distância ponto-malha, paridade ponto-dentro, corte por raio e subdivisão.
 */

import type { Vec } from './formas.ts';
import type { Solido } from './geometria.ts';

export interface Tri {
  a: Vec;
  b: Vec;
  c: Vec;
}

export interface MalhaMm {
  tris: Tri[];
  /** 9 floats por triângulo: ax,ay,az, bx,by,bz, cx,cy,cz (mm). */
  coords: Float64Array;
  tMinX: Float64Array;
  tMaxX: Float64Array;
  tMinY: Float64Array;
  tMaxY: Float64Array;
  tMinZ: Float64Array;
  tMaxZ: Float64Array;
  seen: Int32Array;
  stamp: number;
  min: Vec;
  max: Vec;
  celula: number;
  cellStart2d: Int32Array;
  cellTris2d: Int32Array;
  celula3d: number;
  cellStart3d: Int32Array;
  cellTris3d: Int32Array;
  occ8: Uint32Array;
}

const GRID_2D = 48;
const TOTAL_CELLS_2D = GRID_2D * GRID_2D;
const idx3d = (i: number, j: number, k: number): number => i + (j << 5) + (k << 10);
const TOTAL_CELLS_3D = 32 * 32 * 32;

export function malhaMm(s: Pick<Solido, 'posicoes' | 'indices' | 'min' | 'max'>): MalhaMm {
  const nTris = Math.floor(s.indices.length / 3);
  const tris: Tri[] = new Array(nTris);
  const coords = new Float64Array(nTris * 9);
  const tMinX = new Float64Array(nTris);
  const tMaxX = new Float64Array(nTris);
  const tMinY = new Float64Array(nTris);
  const tMaxY = new Float64Array(nTris);
  const tMinZ = new Float64Array(nTris);
  const tMaxZ = new Float64Array(nTris);
  const pos = s.posicoes;
  const idx = s.indices;
  const celula = Math.max(10, Math.max(s.max[0] - s.min[0], s.max[1] - s.min[1]) / 47);
  const invC2 = 1 / celula;
  const celula3d = Math.max(12, Math.max(s.max[0] - s.min[0], s.max[1] - s.min[1], s.max[2] - s.min[2]) / 31);
  const invC3 = 1 / celula3d;
  const bminX = s.min[0], bminY = s.min[1], bminZ = s.min[2];
  const counts2d = new Int32Array(TOTAL_CELLS_2D);
  const counts3d = new Int32Array(TOTAL_CELLS_3D);
  const occ8 = new Uint32Array(16);

  // Passo 1: preenche arrays planos e contagens CSR 2D e 3D.
  for (let n = 0; n < nTris; n++) {
    const ia = idx[n * 3]! * 3;
    const ib = idx[n * 3 + 1]! * 3;
    const ic = idx[n * 3 + 2]! * 3;
    const ax = pos[ia]! * 1000, ay = pos[ia + 1]! * 1000, az = pos[ia + 2]! * 1000;
    const bx = pos[ib]! * 1000, by = pos[ib + 1]! * 1000, bz = pos[ib + 2]! * 1000;
    const cx = pos[ic]! * 1000, cy = pos[ic + 1]! * 1000, cz = pos[ic + 2]! * 1000;
    const o = n * 9;
    coords[o] = ax; coords[o + 1] = ay; coords[o + 2] = az;
    coords[o + 3] = bx; coords[o + 4] = by; coords[o + 5] = bz;
    coords[o + 6] = cx; coords[o + 7] = cy; coords[o + 8] = cz;
    const mnx = Math.min(ax, bx, cx), mxx = Math.max(ax, bx, cx);
    const mny = Math.min(ay, by, cy), mxy = Math.max(ay, by, cy);
    const mnz = Math.min(az, bz, cz), mxz = Math.max(az, bz, cz);
    tMinX[n] = mnx; tMaxX[n] = mxx;
    tMinY[n] = mny; tMaxY[n] = mxy;
    tMinZ[n] = mnz; tMaxZ[n] = mxz;
    tris[n] = { a: [ax, ay, az], b: [bx, by, bz], c: [cx, cy, cz] };
    const i0 = Math.max(0, Math.min(47, Math.floor((mnx - bminX) * invC2)));
    const i1 = Math.max(0, Math.min(47, Math.floor((mxx - bminX) * invC2)));
    const j0 = Math.max(0, Math.min(47, Math.floor((mny - bminY) * invC2)));
    const j1 = Math.max(0, Math.min(47, Math.floor((mxy - bminY) * invC2)));
    for (let j = j0; j <= j1; j++) {
      const base2 = j * GRID_2D;
      for (let i = i0; i <= i1; i++) counts2d[base2 + i] = counts2d[base2 + i]! + 1;
    }
    const x0 = Math.max(0, Math.min(31, Math.floor((mnx - bminX) * invC3)));
    const x1 = Math.max(0, Math.min(31, Math.floor((mxx - bminX) * invC3)));
    const y0 = Math.max(0, Math.min(31, Math.floor((mny - bminY) * invC3)));
    const y1 = Math.max(0, Math.min(31, Math.floor((mxy - bminY) * invC3)));
    const z0 = Math.max(0, Math.min(31, Math.floor((mnz - bminZ) * invC3)));
    const z1 = Math.max(0, Math.min(31, Math.floor((mxz - bminZ) * invC3)));
    for (let iz = z0; iz <= z1; iz++) {
      const bz3 = iz << 10;
      const cz8 = (iz >> 2) << 6;
      for (let iy = y0; iy <= y1; iy++) {
        const by3 = bz3 + (iy << 5);
        const cy8 = cz8 + ((iy >> 2) << 3);
        for (let ix = x0; ix <= x1; ix++) {
          counts3d[by3 + ix] = counts3d[by3 + ix]! + 1;
          const ci = cy8 + (ix >> 2);
          occ8[ci >>> 5] = occ8[ci >>> 5]! | (1 << (ci & 31));
        }
      }
    }
  }

  // Passo 2: monta CSR compacto das grades 2D e 3D (zero Map, cache-friendly).
  const cellStart2d = new Int32Array(TOTAL_CELLS_2D + 1);
  let total2d = 0;
  for (let c = 0; c < TOTAL_CELLS_2D; c++) { cellStart2d[c] = total2d; total2d += counts2d[c]!; }
  cellStart2d[TOTAL_CELLS_2D] = total2d;
  const cursor2d = cellStart2d.slice(0, TOTAL_CELLS_2D);
  const cellTris2d = new Int32Array(total2d);

  const cellStart3d = new Int32Array(TOTAL_CELLS_3D + 1);
  let totalRefs = 0;
  for (let c = 0; c < TOTAL_CELLS_3D; c++) { cellStart3d[c] = totalRefs; totalRefs += counts3d[c]!; }
  cellStart3d[TOTAL_CELLS_3D] = totalRefs;
  const cursor = cellStart3d.slice(0, TOTAL_CELLS_3D);
  const cellTris3d = new Int32Array(totalRefs);
  for (let n = 0; n < nTris; n++) {
    const i0 = Math.max(0, Math.min(47, Math.floor((tMinX[n]! - bminX) * invC2)));
    const i1 = Math.max(0, Math.min(47, Math.floor((tMaxX[n]! - bminX) * invC2)));
    const j0 = Math.max(0, Math.min(47, Math.floor((tMinY[n]! - bminY) * invC2)));
    const j1 = Math.max(0, Math.min(47, Math.floor((tMaxY[n]! - bminY) * invC2)));
    for (let j = j0; j <= j1; j++) {
      const base2 = j * GRID_2D;
      for (let i = i0; i <= i1; i++) {
        const ci2 = base2 + i;
        const p2 = cursor2d[ci2]!;
        cellTris2d[p2] = n;
        cursor2d[ci2] = p2 + 1;
      }
    }
    const x0 = Math.max(0, Math.min(31, Math.floor((tMinX[n]! - bminX) * invC3)));
    const x1 = Math.max(0, Math.min(31, Math.floor((tMaxX[n]! - bminX) * invC3)));
    const y0 = Math.max(0, Math.min(31, Math.floor((tMinY[n]! - bminY) * invC3)));
    const y1 = Math.max(0, Math.min(31, Math.floor((tMaxY[n]! - bminY) * invC3)));
    const z0 = Math.max(0, Math.min(31, Math.floor((tMinZ[n]! - bminZ) * invC3)));
    const z1 = Math.max(0, Math.min(31, Math.floor((tMaxZ[n]! - bminZ) * invC3)));
    for (let iz = z0; iz <= z1; iz++) {
      const bz3 = iz << 10;
      for (let iy = y0; iy <= y1; iy++) {
        const by3 = bz3 + (iy << 5);
        for (let ix = x0; ix <= x1; ix++) {
          const ci = by3 + ix;
          const pos3 = cursor[ci]!;
          cellTris3d[pos3] = n;
          cursor[ci] = pos3 + 1;
        }
      }
    }
  }
  return { tris, coords, tMinX, tMaxX, tMinY, tMaxY, tMinZ, tMaxZ, seen: new Int32Array(nTris), stamp: 0, min: s.min, max: s.max, celula, cellStart2d, cellTris2d, celula3d, cellStart3d, cellTris3d, occ8 };
}

export const areaDe = (t: Tri): number => {
  const ux = t.b[0] - t.a[0], uy = t.b[1] - t.a[1], uz = t.b[2] - t.a[2];
  const vx = t.c[0] - t.a[0], vy = t.c[1] - t.a[1], vz = t.c[2] - t.a[2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
};

/** Distância ao quadrado de `(px,py,pz)` ao triângulo `n` (regiões de Voronoi, 100% escalar). */
function distSqTri(coords: Float64Array, o: number, px: number, py: number, pz: number): number {
  const ax = coords[o]!, ay = coords[o + 1]!, az = coords[o + 2]!;
  const bx = coords[o + 3]!, by = coords[o + 4]!, bz = coords[o + 5]!;
  const cx = coords[o + 6]!, cy = coords[o + 7]!, cz = coords[o + 8]!;
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return apx * apx + apy * apy + apz * apz;

  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return bpx * bpx + bpy * bpy + bpz * bpz;

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const dx = px - (ax + abx * v), dy = py - (ay + aby * v), dz = pz - (az + abz * v);
    return dx * dx + dy * dy + dz * dz;
  }

  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return cpx * cpx + cpy * cpy + cpz * cpz;

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const dx = px - (ax + acx * w), dy = py - (ay + acy * w), dz = pz - (az + acz * w);
    return dx * dx + dy * dy + dz * dz;
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 >= d3 && d5 >= d6) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    const dx = px - (bx + (cx - bx) * w), dy = py - (by + (cy - by) * w), dz = pz - (bz + (cz - bz) * w);
    return dx * dx + dy * dy + dz * dz;
  }

  const soma = va + vb + vc || 1;
  const v = vb / soma;
  const w = vc / soma;
  const dx = px - (ax + abx * v + acx * w);
  const dy = py - (ay + aby * v + acy * w);
  const dz = pz - (az + abz * v + acz * w);
  return dx * dx + dy * dy + dz * dz;
}

/** `true` se a malha passa a menos de `tol` mm do ponto `(px, py, pz)` (zero alocação). */
export function pertoXYZ(m: MalhaMm, px: number, py: number, pz: number, tol: number): boolean {
  if (
    px < m.min[0] - tol || px > m.max[0] + tol ||
    py < m.min[1] - tol || py > m.max[1] + tol ||
    pz < m.min[2] - tol || pz > m.max[2] + tol
  ) {
    return false;
  }
  const invC3 = 1 / m.celula3d;
  const tolSq = tol * tol;
  const x0 = Math.max(0, Math.min(31, Math.floor((px - tol - m.min[0]) * invC3)));
  const x1 = Math.max(0, Math.min(31, Math.floor((px + tol - m.min[0]) * invC3)));
  const y0 = Math.max(0, Math.min(31, Math.floor((py - tol - m.min[1]) * invC3)));
  const y1 = Math.max(0, Math.min(31, Math.floor((py + tol - m.min[1]) * invC3)));
  const z0 = Math.max(0, Math.min(31, Math.floor((pz - tol - m.min[2]) * invC3)));
  const z1 = Math.max(0, Math.min(31, Math.floor((pz + tol - m.min[2]) * invC3)));
  const stamp = ++m.stamp;
  const seen = m.seen;
  const coords = m.coords;
  const mnX = m.tMinX, mxX = m.tMaxX, mnY = m.tMinY, mxY = m.tMaxY, mnZ = m.tMinZ, mxZ = m.tMaxZ;
  const start = m.cellStart3d;
  const tris3d = m.cellTris3d;
  for (let iz = z0; iz <= z1; iz++) {
    const bz = iz << 10;
    for (let iy = y0; iy <= y1; iy++) {
      const by = bz + (iy << 5);
      for (let ix = x0; ix <= x1; ix++) {
        const ci = by + ix;
        const s0 = start[ci]!;
        const s1 = start[ci + 1]!;
        for (let k = s0; k < s1; k++) {
          const n = tris3d[k]!;
          if (seen[n] === stamp) continue;
          seen[n] = stamp;
          if (mnZ[n]! > pz + tol || mxZ[n]! < pz - tol) continue;
          if (mnX[n]! > px + tol || mxX[n]! < px - tol) continue;
          if (mnY[n]! > py + tol || mxY[n]! < py - tol) continue;
          if (distSqTri(coords, n * 9, px, py, pz) <= tolSq) return true;
        }
      }
    }
  }
  return false;
}

/** `true` se a malha passa a menos de `tol` mm do ponto. */
export function perto(m: MalhaMm, p: Vec, tol: number): boolean {
  return pertoXYZ(m, p[0], p[1], p[2], tol);
}

/** `true` se algum triângulo da malha intersecta a caixa `[min..max]`, usando máscara 8³ + CSR 32³. */
export function temTriNaCaixa(
  m: MalhaMm,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
): boolean {
  if (
    maxX < m.min[0] || minX > m.max[0] ||
    maxY < m.min[1] || minY > m.max[1] ||
    maxZ < m.min[2] || minZ > m.max[2]
  ) {
    return false;
  }
  const invC3 = 1 / m.celula3d;
  const x0 = Math.max(0, Math.min(31, Math.floor((minX - m.min[0]) * invC3)));
  const x1 = Math.max(0, Math.min(31, Math.floor((maxX - m.min[0]) * invC3)));
  const y0 = Math.max(0, Math.min(31, Math.floor((minY - m.min[1]) * invC3)));
  const y1 = Math.max(0, Math.min(31, Math.floor((maxY - m.min[1]) * invC3)));
  const z0 = Math.max(0, Math.min(31, Math.floor((minZ - m.min[2]) * invC3)));
  const z1 = Math.max(0, Math.min(31, Math.floor((maxZ - m.min[2]) * invC3)));
  const occ8 = m.occ8;
  let temOcupada = false;
  for (let cz = z0 >> 2; cz <= z1 >> 2 && !temOcupada; cz++) {
    for (let cy = y0 >> 2; cy <= y1 >> 2 && !temOcupada; cy++) {
      for (let cx = x0 >> 2; cx <= x1 >> 2; cx++) {
        const ci = (cz << 6) + (cy << 3) + cx;
        if ((occ8[ci >>> 5]! & (1 << (ci & 31))) !== 0) { temOcupada = true; break; }
      }
    }
  }
  if (!temOcupada) return false;
  if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > 64) return true;
  const mnX = m.tMinX, mxX = m.tMaxX, mnY = m.tMinY, mxY = m.tMaxY, mnZ = m.tMinZ, mxZ = m.tMaxZ;
  const start = m.cellStart3d;
  const tris3d = m.cellTris3d;
  for (let iz = z0; iz <= z1; iz++) {
    for (let iy = y0; iy <= y1; iy++) {
      for (let ix = x0; ix <= x1; ix++) {
        const ci = idx3d(ix, iy, iz);
        const s0 = start[ci]!;
        const s1 = start[ci + 1]!;
        if (s0 === s1) continue;
        for (let k = s0; k < s1; k++) {
          const n = tris3d[k]!;
          if (
            mnX[n]! <= maxX && mxX[n]! >= minX &&
            mnY[n]! <= maxY && mxY[n]! >= minY &&
            mnZ[n]! <= maxZ && mxZ[n]! >= minZ
          ) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/** Cotas z em que a reta vertical por (x, y) corta a malha, em ordem crescente. */
export function cortesVerticais(m: MalhaMm, x: number, y: number): number[] {
  const px = x + 1.37e-4;
  const py = y + 2.91e-4;
  const saida: number[] = [];
  const ix = Math.floor((px - m.min[0]) / m.celula);
  const iy = Math.floor((py - m.min[1]) / m.celula);
  if (ix < 0 || ix >= GRID_2D || iy < 0 || iy >= GRID_2D) return saida;
  const ci = iy * GRID_2D + ix;
  const s0 = m.cellStart2d[ci]!;
  const s1 = m.cellStart2d[ci + 1]!;
  const tris2d = m.cellTris2d;
  const coords = m.coords;
  for (let k = s0; k < s1; k++) {
    const n = tris2d[k]!;
    const o = n * 9;
    const ax = coords[o]!, ay = coords[o + 1]!, az = coords[o + 2]!;
    const bx = coords[o + 3]!, by = coords[o + 4]!, bz = coords[o + 5]!;
    const cx = coords[o + 6]!, cy = coords[o + 7]!, cz = coords[o + 8]!;
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d;
    if (l1 < 0) continue;
    const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d;
    if (l2 < 0 || l1 + l2 > 1) continue;
    saida.push(l1 * az + l2 * bz + (1 - l1 - l2) * cz);
  }
  return saida.sort((p, q) => p - q);
}

/** Distância (mm) do ponto à malha, até `maximo`; busca binária sobre `perto`. */
export function distancia(m: MalhaMm, p: Vec, maximo = 64): number {
  if (!perto(m, p, maximo)) return maximo;
  let baixo = 0;
  let alto = maximo;
  for (let k = 0; k < 12; k++) {
    const meioDe = (baixo + alto) / 2;
    if (perto(m, p, meioDe)) alto = meioDe;
    else baixo = meioDe;
  }
  return alto;
}

/** Teste ponto-dentro por paridade de raio vertical (CSR 2D plano, zero alocação). */
export function dentroXYZ(m: MalhaMm, px0: number, py0: number, pz: number): boolean {
  if (px0 < m.min[0] || px0 > m.max[0] || py0 < m.min[1] || py0 > m.max[1] || pz < m.min[2] || pz > m.max[2]) {
    return false;
  }
  const px = px0 + 1.37e-4;
  const py = py0 + 2.91e-4;
  const ix = Math.floor((px - m.min[0]) / m.celula);
  const iy = Math.floor((py - m.min[1]) / m.celula);
  if (ix < 0 || ix >= GRID_2D || iy < 0 || iy >= GRID_2D) return false;
  const ci = iy * GRID_2D + ix;
  const s0 = m.cellStart2d[ci]!;
  const s1 = m.cellStart2d[ci + 1]!;
  if (s0 === s1) return false;
  const tris2d = m.cellTris2d;
  const coords = m.coords;
  const mxZ = m.tMaxZ;
  let acima = 0;
  for (let k = s0; k < s1; k++) {
    const n = tris2d[k]!;
    if (mxZ[n]! <= pz) continue;
    const o = n * 9;
    const ax = coords[o]!, ay = coords[o + 1]!, az = coords[o + 2]!;
    const bx = coords[o + 3]!, by = coords[o + 4]!, bz = coords[o + 5]!;
    const cx = coords[o + 6]!, cy = coords[o + 7]!, cz = coords[o + 8]!;
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d;
    if (l1 < 0) continue;
    const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d;
    if (l2 < 0 || l1 + l2 > 1) continue;
    if (l1 * az + l2 * bz + (1 - l1 - l2) * cz > pz) acima += 1;
  }
  return (acima & 1) === 1;
}

export function dentro(m: MalhaMm, p: Vec): boolean {
  return dentroXYZ(m, p[0], p[1], p[2]);
}

const meio = (p: Vec, q: Vec): Vec => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
const lado = (p: Vec, q: Vec): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

/**
 * Corta os lados maiores que `h` até todos caberem. A decisão é por LADO, então dois vizinhos cortam o lado comum no
 * mesmo ponto. `visitar` recebe os triângulos finais; `podar` descarta ramos fora da região de interesse.
 */
export function subdividir(t: Tri, h: number, visitar: (t: Tri) => void, podar?: (t: Tri) => boolean): void {
  if (podar?.(t)) return;
  const pts = [t.a, t.b, t.c] as const;
  const longos = [lado(t.a, t.b) > h, lado(t.b, t.c) > h, lado(t.c, t.a) > h];
  const quantos = longos.filter(Boolean).length;
  if (quantos === 0) return visitar(t);
  const ir = (a: Vec, b: Vec, c: Vec): void => subdividir({ a, b, c }, h, visitar, podar);
  if (quantos === 3) {
    const [ab, bc, ca] = [meio(t.a, t.b), meio(t.b, t.c), meio(t.c, t.a)];
    ir(t.a, ab, ca);
    ir(ab, t.b, bc);
    ir(ca, bc, t.c);
    return ir(ab, bc, ca);
  }
  const i = quantos === 1 ? longos.indexOf(true) : (longos.indexOf(false) + 1) % 3;
  const [a, b, c] = [pts[i]!, pts[(i + 1) % 3]!, pts[(i + 2) % 3]!];
  const ab = meio(a, b);
  if (quantos === 1) {
    ir(a, ab, c);
    return ir(ab, b, c);
  }
  const bc = meio(b, c);
  ir(ab, b, bc);
  ir(a, ab, bc);
  ir(a, bc, c);
}

/** Primeiro ponto da malha numa reta paralela a `eixo`, vindo do lado pedido; `null` se a reta não a toca. */
export function naSuperficie(m: MalhaMm, eixo: 0 | 1 | 2, sentido: 'menor' | 'maior', a: number, b: number): number | null {
  const [u, v] = ([0, 1, 2] as const).filter((d) => d !== eixo) as [0 | 1 | 2, 0 | 1 | 2];
  const virar = (p: Vec): Vec => [p[u], p[v], p[eixo]];
  const trocada = eixo === 2 ? m : malhaMm({
    posicoes: m.tris.flatMap((t) => [t.a, t.b, t.c].flatMap((p) => virar(p).map((n) => n / 1000))),
    indices: Array.from({ length: m.tris.length * 3 }, (_, i) => i),
    min: virar(m.min),
    max: virar(m.max),
  });
  const cortes = cortesVerticais(trocada, a, b);
  return (sentido === 'menor' ? cortes[0] : cortes[cortes.length - 1]) ?? null;
}
