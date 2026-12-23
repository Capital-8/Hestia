import * as THREE from 'three';

/** Triângulo mais próximo atingido pelo raio, no espaço local da malha. */
export interface TriBvhHit {
  faceIndex: number;
  distance: number;
  point: THREE.Vector3;
  /** No raio grosso (`raio > 0`), distância perpendicular do eixo do raio ao triângulo (espaço local). */
  distanciaEixo?: number;
}

/** BVH de triângulos de uma geometria indexada: caixas alinhadas, divisão por mediana e folhas de até 8 triângulos. */
export interface TriBvh {
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
  /** Ordem dos triângulos nas folhas (valores são `faceIndex`). */
  order: Uint32Array;
  /** Caixa de cada nó: minx, miny, minz, maxx, maxy, maxz. */
  bounds: Float64Array;
  /** Filho esquerdo; −1 marca folha. */
  left: Int32Array;
  right: Int32Array;
  first: Uint32Array;
  count: Uint32Array;
  stats: { triangles: number; nodes: number; leaves: number; depth: number; tested: number };
}

const LEAF = 8;

/** Constrói o BVH a partir das posições e dos índices da geometria (triângulos de 3 em 3). */
export function buildTriBvh(positions: ArrayLike<number>, indices: ArrayLike<number>): TriBvh {
  const triangles = Math.floor(indices.length / 3);
  const maxNodes = Math.max(1, triangles * 2 - 1);
  const bvh: TriBvh = {
    positions,
    indices,
    order: new Uint32Array(triangles),
    bounds: new Float64Array(maxNodes * 6),
    left: new Int32Array(maxNodes),
    right: new Int32Array(maxNodes),
    first: new Uint32Array(maxNodes),
    count: new Uint32Array(maxNodes),
    stats: { triangles, nodes: 0, leaves: 0, depth: 0, tested: 0 },
  };
  if (!triangles) return bvh;

  const centroids = new Float64Array(triangles * 3);
  for (let t = 0; t < triangles; t++) {
    bvh.order[t] = t;
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = 0; k < 3; k++) {
      const v = indices[t * 3 + k]! * 3;
      x += positions[v]!;
      y += positions[v + 1]!;
      z += positions[v + 2]!;
    }
    centroids[t * 3] = x / 3;
    centroids[t * 3 + 1] = y / 3;
    centroids[t * 3 + 2] = z / 3;
  }

  // Chave de divisão de cada triângulo no eixo do nó atual (só vale no intervalo do nó; reescrita a cada nível).
  const keys = new Float64Array(triangles);
  let next = 0;
  const build =(start: number, end: number, depth: number): number => {
    const node = next++;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    let cMinX = Infinity;
    let cMinY = Infinity;
    let cMinZ = Infinity;
    let cMaxX = -Infinity;
    let cMaxY = -Infinity;
    let cMaxZ = -Infinity;
    for (let i = start; i < end; i++) {
      const t = bvh.order[i]!;
      const cx = centroids[t * 3]!;
      const cy = centroids[t * 3 + 1]!;
      const cz = centroids[t * 3 + 2]!;
      if (cx < cMinX) cMinX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cz < cMinZ) cMinZ = cz;
      if (cx > cMaxX) cMaxX = cx;
      if (cy > cMaxY) cMaxY = cy;
      if (cz > cMaxZ) cMaxZ = cz;
      for (let k = 0; k < 3; k++) {
        const v = indices[t * 3 + k]! * 3;
        const x = positions[v]!;
        const y = positions[v + 1]!;
        const z = positions[v + 2]!;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
      }
    }
    const b = node * 6;
    bvh.bounds[b] = minX;
    bvh.bounds[b + 1] = minY;
    bvh.bounds[b + 2] = minZ;
    bvh.bounds[b + 3] = maxX;
    bvh.bounds[b + 4] = maxY;
    bvh.bounds[b + 5] = maxZ;
    if (depth > bvh.stats.depth) bvh.stats.depth = depth;

    if (end - start <= LEAF) {
      bvh.left[node] = -1;
      bvh.first[node] = start;
      bvh.count[node] = end - start;
      bvh.stats.leaves++;
      return node;
    }

    const ex = cMaxX - cMinX;
    const ey = cMaxY - cMinY;
    const ez = cMaxZ - cMinZ;
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const mid = (start + end) >> 1;
    for (let i = start; i < end; i++) {
      const t = bvh.order[i]!;
      keys[t] = centroids[t * 3 + axis]!;
    }
    selectKth(bvh.order, keys, start, end - 1, mid);

    bvh.left[node] = build(start, mid, depth + 1);
    bvh.right[node] = build(mid, end, depth + 1);
    return node;
  };

  build(0, triangles, 0);
  bvh.stats.nodes = next;
  // Descarta a sobra alocada para o pior caso (folha de 1 triângulo): economiza ~6×–8× de RAM no fallback TS.
  if (next < maxNodes) {
    bvh.bounds = bvh.bounds.slice(0, next * 6);
    bvh.left = bvh.left.slice(0, next);
    bvh.right = bvh.right.slice(0, next);
    bvh.first = bvh.first.slice(0, next);
    bvh.count = bvh.count.slice(0, next);
  }
  return bvh;
}

/**
 * Triângulo mais próximo atingido por `ray` (espaço local), com interseção de Möller–Trumbore. O `side` segue o
 * material da malha, como o `Raycaster`: `FrontSide` descarta as faces de trás, `BackSide` as da frente e `DoubleSide`
 * aceita as duas. `accept` filtra triângulos (usado para exigir uma faixa de elemento).
 *
 * `raio` > 0 transforma o raio num raio "grosso" (cápsula): um triângulo a até `raio` metros do eixo conta como
 * atingido. É o que dá a tolerância em pixels das peças MEP finas sem varrer todas as peças. O ponto devolvido é o do
 * eixo do raio no `t` de maior aproximação (na interseção exata, o próprio ponto da face).
 */
export function raycastTriBvh(
  bvh: TriBvh,
  ray: THREE.Ray,
  maxDist = Infinity,
  side: THREE.Side = THREE.DoubleSide,
  accept?: (faceIndex: number) => boolean,
  raio = 0,
): TriBvhHit | null {
  bvh.stats.tested = 0;
  if (!bvh.stats.triangles || maxDist <= 0) return null;

  const { positions, indices, order, bounds, left, right, first, count } = bvh;
  const ox = ray.origin.x;
  const oy = ray.origin.y;
  const oz = ray.origin.z;
  const dx = ray.direction.x;
  const dy = ray.direction.y;
  const dz = ray.direction.z;

  if (raio > 0) {
    // Raio grosso (peças MEP): vence a face de menor distância ao eixo, com o menor `t` no empate; não poda por `t`
    // porque uma face mais ao longe pode estar mais perto do raio.
    let bestT = maxDist, bestFace = -1, bestDist2 = Infinity;
    const stack: number[] = [0];
    while (stack.length) {
      const node = stack.pop()!;
      if (!hitBox(bounds, node, ox, oy, oz, dx, dy, dz, maxDist, raio)) continue;
      if (left[node] !== -1) { stack.push(left[node]!, right[node]!); continue; }
      for (let i = first[node]!, end = i + count[node]!; i < end; i++) {
        const face = order[i]!;
        bvh.stats.tested++;
        if (accept && !accept(face)) continue;
        const cand = closestTriangle(positions, indices, face, ox, oy, oz, dx, dy, dz, raio);
        if (cand === null) continue;
        const { t, distancia2 } = cand;
        if (distancia2 < bestDist2 || (distancia2 === bestDist2 && (t < bestT || (t === bestT && (bestFace < 0 || face < bestFace))))) {
          bestDist2 = distancia2;
          bestT = t;
          bestFace = face;
        }
      }
    }
    if (bestFace < 0) return null;
    return { faceIndex: bestFace, distance: bestT, point: ray.at(bestT, new THREE.Vector3()), distanciaEixo: Math.sqrt(bestDist2) };
  }

  let bestT = maxDist, bestFace = -1;
  const stack: number[] = [0];
  while (stack.length) {
    const node = stack.pop()!;
    if (!hitBox(bounds, node, ox, oy, oz, dx, dy, dz, bestT, raio)) continue;
    if (left[node] !== -1) { stack.push(left[node]!, right[node]!); continue; }
    for (let i = first[node]!, end = i + count[node]!; i < end; i++) {
      const face = order[i]!;
      bvh.stats.tested++;
      if (accept && !accept(face)) continue;
      const t = intersectTriangle(positions, indices, face, ox, oy, oz, dx, dy, dz, side);
      if (t !== null && (t < bestT || (t === bestT && (bestFace < 0 || face < bestFace)))) {
        bestT = t;
        bestFace = face;
      }
    }
  }
  if (bestFace < 0) return null;
  return { faceIndex: bestFace, distance: bestT, point: ray.at(bestT, new THREE.Vector3()) };
}

/**
 * Menor `t` do raio em que ele chega a até `raio` do triângulo; null se o triângulo fica mais longe. Primeiro testa a
 * projeção do raio no plano do triângulo (interseção ou passagem por dentro); se ficar fora, mede a distância às três
 * arestas. É a conta exata de distância raio–triângulo, e não uma amostragem de raios vizinhos. Devolve também a
 * distância ao quadrado do eixo ao triângulo (0 quando o raio atravessa a face), para escolher o mais próximo do raio.
 */
function closestTriangle(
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

/**
 * Põe em `order[k]` o triângulo que ficaria ali numa ordenação por `key` no intervalo [lo, hi] (inclusive), com os de
 * chave menor antes e os de chave maior depois (seleção de Wirth). Sem alocar e sem ordenar tudo: a divisão por mediana
 * só precisa disso.
 */
function selectKth(order: Uint32Array, key: Float64Array, lo: number, hi: number, k: number): void {
  let l = lo;
  let r = hi;
  while (l < r) {
    const x = key[order[k]!]!;
    let i = l;
    let j = r;
    do {
      while (key[order[i]!]! < x) i++;
      while (x < key[order[j]!]!) j--;
      if (i <= j) {
        const t = order[i]!;
        order[i] = order[j]!;
        order[j] = t;
        i++;
        j--;
      }
    } while (i <= j);
    if (j < k) l = i;
    if (k < i) r = j;
  }
}

function hitBox(
  bounds: Float64Array,
  node: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  raio = 0,
): boolean {
  const b = node * 6;
  let tmin = 0;
  let tmax = maxDist;
  for (let axis = 0; axis < 3; axis++) {
    const o = axis === 0 ? ox : axis === 1 ? oy : oz;
    const d = axis === 0 ? dx : axis === 1 ? dy : dz;
    const lo = bounds[b + axis]! - raio;
    const hi = bounds[b + 3 + axis]! + raio;
    if (d === 0) {
      if (o < lo || o > hi) return false;
      continue;
    }
    const inv = 1 / d;
    let t1 = (lo - o) * inv;
    let t2 = (hi - o) * inv;
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  return true;
}

function intersectTriangle(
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
