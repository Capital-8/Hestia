import * as THREE from 'three';
import { closestTriangle, intersectTriangle } from './triBvhTriangulo.ts';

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
