import * as THREE from 'three';

/*
 * Geometria raio–triângulo usada pelo BVH (`triBvh.ts`): interseção exata e distância do eixo do raio à face.
 * O `THREE` entra só para o lado do material.
 */

/**
 * Menor `t` do raio em que ele chega a até `raio` do triângulo; null se o triângulo fica mais longe. Primeiro testa a
 * projeção do raio no plano do triângulo (interseção ou passagem por dentro); se ficar fora, mede a distância às três
 * arestas. É a conta exata de distância raio–triângulo, e não uma amostragem de raios vizinhos. Devolve também a
 * distância ao quadrado do eixo ao triângulo (0 quando o raio atravessa a face), para escolher o mais próximo do raio.
 */
export function closestTriangle(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  face: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  raio: number,
): { t: number; distancia2: number } | null {
  const ia = indices[face * 3]! * 3;
  const ib = indices[face * 3 + 1]! * 3;
  const ic = indices[face * 3 + 2]! * 3;
  const ax = positions[ia]!;
  const ay = positions[ia + 1]!;
  const az = positions[ia + 2]!;
  const bx = positions[ib]!;
  const by = positions[ib + 1]!;
  const bz = positions[ib + 2]!;
  const cx = positions[ic]!;
  const cy = positions[ic + 1]!;
  const cz = positions[ic + 2]!;

  const e1x = bx - ax;
  const e1y = by - ay;
  const e1z = bz - az;
  const e2x = cx - ax;
  const e2y = cy - ay;
  const e2z = cz - az;
  const nx = e1y * e2z - e1z * e2y;
  const ny = e1z * e2x - e1x * e2z;
  const nz = e1x * e2y - e1y * e2x;
  const n2 = nx * nx + ny * ny + nz * nz;
  if (n2 === 0) return null;
  const denom = dx * nx + dy * ny + dz * nz;

  if (denom !== 0) {
    const tPlano = -((ox - ax) * nx + (oy - ay) * ny + (oz - az) * nz) / denom;
    if (tPlano >= 0) {
      const px = ox + dx * tPlano;
      const py = oy + dy * tPlano;
      const pz = oz + dz * tPlano;
      // Baricêntricas por produto interno (robusto também para triângulos muito finos).
      const v0x = e1x;
      const v0y = e1y;
      const v0z = e1z;
      const v1x = e2x;
      const v1y = e2y;
      const v1z = e2z;
      const v2x = px - ax;
      const v2y = py - ay;
      const v2z = pz - az;
      const d00 = v0x * v0x + v0y * v0y + v0z * v0z;
      const d01 = v0x * v1x + v0y * v1y + v0z * v1z;
      const d11 = v1x * v1x + v1y * v1y + v1z * v1z;
      const d20 = v2x * v0x + v2y * v0y + v2z * v0z;
      const d21 = v2x * v1x + v2y * v1y + v2z * v1z;
      const den = d00 * d11 - d01 * d01;
      if (den !== 0) {
        const u = (d11 * d20 - d01 * d21) / den;
        const v = (d00 * d21 - d01 * d20) / den;
        if (u >= 0 && v >= 0 && u + v <= 1) return { t: tPlano, distancia2: 0 };
      }
    }
  }

  let melhor: { t: number; distancia2: number } | null = null;
  const raio2 = raio * raio;
  for (const [ex, ey, ez, fx, fy, fz] of [
    [ax, ay, az, bx, by, bz],
    [bx, by, bz, cx, cy, cz],
    [cx, cy, cz, ax, ay, az],
  ] as const) {
    const d2 = distanciaRaioSegmento(ox, oy, oz, dx, dy, dz, ex, ey, ez, fx, fy, fz);
    if (d2.distancia2 > raio2) continue;
    if (melhor === null || d2.distancia2 < melhor.distancia2 || (d2.distancia2 === melhor.distancia2 && d2.t < melhor.t))
      melhor = { t: d2.t, distancia2: d2.distancia2 };
  }
  return melhor;
}

/** Distância ao quadrado entre o raio (t ≥ 0) e o segmento [a, b], com o `t` do ponto mais próximo do raio. */
function distanciaRaioSegmento(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): { t: number; distancia2: number } {
  const vx = bx - ax;
  const vy = by - ay;
  const vz = bz - az;
  const wx = ox - ax;
  const wy = oy - ay;
  const wz = oz - az;
  const a = dx * dx + dy * dy + dz * dz;
  const b = dx * vx + dy * vy + dz * vz;
  const c = vx * vx + vy * vy + vz * vz;
  const d = dx * wx + dy * wy + dz * wz;
  const e = vx * wx + vy * wy + vz * wz;
  const den = a * c - b * b;
  let tc = den === 0 ? 0 : (a * e - b * d) / den;
  if (tc < 0) tc = 0;
  else if (tc > 1) tc = 1;
  let sc = a === 0 ? 0 : (b * tc - d) / a;
  if (sc < 0) {
    sc = 0;
    tc = c === 0 ? 0 : e / c;
    if (tc < 0) tc = 0;
    else if (tc > 1) tc = 1;
  }
  const px = ox + dx * sc;
  const py = oy + dy * sc;
  const pz = oz + dz * sc;
  const qx = ax + vx * tc;
  const qy = ay + vy * tc;
  const qz = az + vz * tc;
  const rx = px - qx;
  const ry = py - qy;
  const rz = pz - qz;
  return { t: sc, distancia2: rx * rx + ry * ry + rz * rz };
}

export function intersectTriangle(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  face: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  side: THREE.Side,
): number | null {
  const ia = indices[face * 3]! * 3;
  const ib = indices[face * 3 + 1]! * 3;
  const ic = indices[face * 3 + 2]! * 3;
  const ax = positions[ia]!;
  const ay = positions[ia + 1]!;
  const az = positions[ia + 2]!;
  const e1x = positions[ib]! - ax;
  const e1y = positions[ib + 1]! - ay;
  const e1z = positions[ib + 2]! - az;
  const e2x = positions[ic]! - ax;
  const e2y = positions[ic + 1]! - ay;
  const e2z = positions[ic + 2]! - az;

  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (side === THREE.FrontSide) {
    if (!(det > 0)) return null;
  } else if (side === THREE.BackSide) {
    if (!(det < 0)) return null;
  } else if (det === 0) {
    return null;
  }

  const inv = 1 / det;
  const tx = ox - ax;
  const ty = oy - ay;
  const tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return null;

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return null;

  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t >= 0 ? t : null;
}
