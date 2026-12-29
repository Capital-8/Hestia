import * as THREE from 'three';
import type { LoteSolido } from './solids.ts';
import type { ColecaoCaixas } from './caixasDoNivel3d.ts';

export interface VetoresParte {
  trianglePositions: Float32Array;
  triangleIndices: Uint32Array;
  edges: Float32Array;
  box: THREE.Box3;
  boxEdificacao?: THREE.Box3;
}

export interface EntradaNivelVetores {
  levelId: string;
  chave: string;
  grupo: THREE.Group;
  lotes?: LoteSolido[];
  instancias?: ColecaoCaixas[];
  arestas?: Float32Array;
}

/** Verifica rapidamente se uma matriz 4x4 coluna-maior é a identidade exata. */
export function ehMatrizIdentidade(el: ArrayLike<number>): boolean {
  return (
    el[0] === 1 && el[1] === 0 && el[2] === 0 && el[3] === 0 &&
    el[4] === 0 && el[5] === 1 && el[6] === 0 && el[7] === 0 &&
    el[8] === 0 && el[9] === 0 && el[10] === 1 && el[11] === 0 &&
    el[12] === 0 && el[13] === 0 && el[14] === 0 && el[15] === 1
  );
}

interface Limites {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  eMinX: number; eMinY: number; eMinZ: number;
  eMaxX: number; eMaxY: number; eMaxZ: number;
}

function criarLimites(): Limites {
  return {
    minX: Infinity, minY: Infinity, minZ: Infinity,
    maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity,
    eMinX: Infinity, eMinY: Infinity, eMinZ: Infinity,
    eMaxX: -Infinity, eMaxY: -Infinity, eMaxZ: -Infinity,
  };
}

function finalizarLimites(l: Limites): { box: THREE.Box3; boxEdificacao?: THREE.Box3 } {
  const box = new THREE.Box3();
  if (l.minX <= l.maxX) {
    box.min.set(l.minX, l.minY, l.minZ);
    box.max.set(l.maxX, l.maxY, l.maxZ);
  }
  if (l.eMinX <= l.eMaxX) {
    const boxEdificacao = new THREE.Box3();
    boxEdificacao.min.set(l.eMinX, l.eMinY, l.eMinZ);
    boxEdificacao.max.set(l.eMaxX, l.eMaxY, l.eMaxZ);
    return { box, boxEdificacao };
  }
  return { box };
}

function expandirBloco(l: Limites, arr: ArrayLike<number>, start: number, count: number, doTerreno: boolean): void {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const end = start + count;
  for (let i = start; i < end; i += 3) {
    const x = arr[i]!;
    const y = arr[i + 1]!;
    const z = arr[i + 2]!;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (minX > maxX) return;
  if (minX < l.minX) l.minX = minX; if (maxX > l.maxX) l.maxX = maxX;
  if (minY < l.minY) l.minY = minY; if (maxY > l.maxY) l.maxY = maxY;
  if (minZ < l.minZ) l.minZ = minZ; if (maxZ > l.maxZ) l.maxZ = maxZ;
  if (!doTerreno) {
    if (minX < l.eMinX) l.eMinX = minX; if (maxX > l.eMaxX) l.eMaxX = maxX;
    if (minY < l.eMinY) l.eMinY = minY; if (maxY > l.eMaxY) l.eMaxY = maxY;
    if (minZ < l.eMinZ) l.eMinZ = minZ; if (maxZ > l.eMaxZ) l.eMaxZ = maxZ;
  }
}

function transformarBloco(
  src: ArrayLike<number>,
  dst: Float32Array,
  dstOff: number,
  nVerts: number,
  el: ArrayLike<number>,
  l: Limites,
  doTerreno: boolean,
): void {
  const m0 = el[0]!, m1 = el[1]!, m2 = el[2]!;
  const m4 = el[4]!, m5 = el[5]!, m6 = el[6]!;
  const m8 = el[8]!, m9 = el[9]!, m10 = el[10]!;
  const m12 = el[12]!, m13 = el[13]!, m14 = el[14]!;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let o = dstOff;
  for (let i = 0; i < nVerts; i++) {
    const s = i * 3;
    const x = src[s]!, y = src[s + 1]!, z = src[s + 2]!;
    const wx = m0 * x + m4 * y + m8 * z + m12;
    const wy = m1 * x + m5 * y + m9 * z + m13;
    const wz = m2 * x + m6 * y + m10 * z + m14;
    dst[o++] = wx; dst[o++] = wy; dst[o++] = wz;
    if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy; if (wy > maxY) maxY = wy;
    if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
  }
  if (minX > maxX) return;
  if (minX < l.minX) l.minX = minX; if (maxX > l.maxX) l.maxX = maxX;
  if (minY < l.minY) l.minY = minY; if (maxY > l.maxY) l.maxY = maxY;
  if (minZ < l.minZ) l.minZ = minZ; if (maxZ > l.maxZ) l.maxZ = maxZ;
  if (!doTerreno) {
    if (minX < l.eMinX) l.eMinX = minX; if (maxX > l.eMaxX) l.eMaxX = maxX;
    if (minY < l.eMinY) l.eMinY = minY; if (maxY > l.eMaxY) l.eMaxY = maxY;
    if (minZ < l.eMinZ) l.eMinZ = minZ; if (maxZ > l.eMaxZ) l.eMaxZ = maxZ;
  }
}

function faixaDe(
  o: THREE.Mesh,
  pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  indice: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null,
): { inicio: number; fim: number; qtdIdx: number } {
  const dr = o.geometry.drawRange;
  const total = indice ? indice.count : pos.count;
  const inicio = Number.isFinite(dr.start) ? Math.max(0, dr.start) : 0;
  const contar = Number.isFinite(dr.count) ? Math.min(total, inicio + dr.count) : total;
  const qtdTri = contar - inicio >= 3 ? Math.floor((contar - inicio) / 3) : 0;
  return { inicio, fim: inicio + qtdTri * 3, qtdIdx: qtdTri * 3 };
}

function arestasDesenhadas(
  o: THREE.LineSegments,
  pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): { inicio: number; fim: number } {
  const dr = o.geometry.drawRange;
  const fim = Number.isFinite(dr.count) ? Math.min(pos.count, dr.start + dr.count) : pos.count;
  const inicio = Math.max(0, dr.start);
  return { inicio: Number.isFinite(inicio) ? inicio : 0, fim: Number.isFinite(fim) ? fim : 0 };
}

function materialInvisivel(o: THREE.Object3D): boolean {
  if (!(o instanceof THREE.Mesh)) return false;
  const mat = o.material;
  return !Array.isArray(mat) && mat !== null && mat !== undefined && mat.colorWrite === false;
}

/** Exporta todos os triângulos e arestas visíveis de uma lista de objetos 3D com caminho rápido para matriz identidade. */
export function exportarVetoresDeObjetos(
  raizes: readonly THREE.Object3D[],
  opcoes: {
    visivel: (o: THREE.Object3D) => boolean;
    pular?: (o: THREE.Object3D) => boolean;
    doTerreno: (o: THREE.Object3D) => boolean;
    ignorarInvisivel?: boolean;
  },
  extra?: {
    lotes?: readonly LoteSolido[];
    instancias?: readonly ColecaoCaixas[];
    arestas?: Float32Array;
    caixaUnitaria?: THREE.BufferGeometry;
  },
): VetoresParte {
  const objetos: Array<THREE.LineSegments | THREE.Mesh> = [];
  let nVerts = 0;
  let nIndices = 0;
  let nPontosAresta = 0;

  for (const raiz of raizes) {
    raiz.updateMatrixWorld(true);
    raiz.traverse((o) => {
      if (opcoes.pular?.(o)) return;
      if (!opcoes.visivel(o)) return;
      if (opcoes.ignorarInvisivel && materialInvisivel(o)) return;
      if (o instanceof THREE.LineSegments) {
        const pos = o.geometry.getAttribute('position');
        if (!pos) return;
        const { inicio, fim } = arestasDesenhadas(o, pos);
        if (fim > inicio) nPontosAresta += fim - inicio;
        objetos.push(o);
        return;
      }
      if (!(o instanceof THREE.Mesh)) return;
      const pos = o.geometry.getAttribute('position');
      if (!pos || pos.count === 0) return;
      const indice = o.geometry.index;
      const { qtdIdx } = faixaDe(o, pos, indice);
      if (qtdIdx > 0) {
        const reps = o instanceof THREE.InstancedMesh ? o.count : 1;
        nIndices += qtdIdx * reps;
        nVerts += (indice ? pos.count : qtdIdx) * reps;
      }
      objetos.push(o);
    });
  }

  // Geometria direta do nível (`lotes`, `instancias`, `arestas`) quando o merge de GPU é pulado.
  const boxPos = extra?.caixaUnitaria?.getAttribute('position') as THREE.BufferAttribute | undefined;
  const boxIdx = extra?.caixaUnitaria?.index ?? null;
  const boxV = boxPos?.count ?? 0;
  const boxI = boxIdx ? boxIdx.count : boxV;
  for (const b of extra?.lotes ?? []) {
    const vCnt = Math.floor(b.positions.length / 3);
    const iCnt = Math.floor(b.indices.length / 3) * 3;
    if (vCnt > 0 && iCnt > 0) { nVerts += vCnt; nIndices += iCnt; }
  }
  for (const col of extra?.instancias ?? []) {
    const reps = Math.floor(col.matrizes.length / 16);
    if (reps > 0 && boxV > 0 && boxI > 0) { nVerts += boxV * reps; nIndices += boxI * reps; }
  }
  if (extra?.arestas && extra.arestas.length >= 6) {
    nPontosAresta += Math.floor(extra.arestas.length / 3);
  }

  const trianglePositions = new Float32Array(nVerts * 3);
  const triangleIndices = new Uint32Array(nIndices);
  const edges = new Float32Array(nPontosAresta * 3);
  const lim = criarLimites();
  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const combinada = new THREE.Matrix4();
  let pVert = 0;
  let pIdx = 0;
  let pEdge = 0;

  const emitirMalha = (
    o: THREE.Mesh,
    pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
    indice: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null,
    matriz: THREE.Matrix4,
    terreno: boolean,
  ): void => {
    const { inicio, fim, qtdIdx } = faixaDe(o, pos, indice);
    if (qtdIdx === 0) return;
    const base = pVert;
    const el = matriz.elements;
    const ident = ehMatrizIdentidade(el);
    const direto = !(pos instanceof THREE.InterleavedBufferAttribute) && pos.itemSize === 3 && pos.array instanceof Float32Array;
    if (indice) {
      const qtdV = pos.count;
      if (direto && ident) {
        const src = pos.array as Float32Array;
        const view = src.subarray(0, qtdV * 3);
        trianglePositions.set(view, pVert * 3);
        expandirBloco(lim, trianglePositions, pVert * 3, qtdV * 3, terreno);
        pVert += qtdV;
      } else if (direto) {
        transformarBloco(pos.array as Float32Array, trianglePositions, pVert * 3, qtdV, el, lim, terreno);
        pVert += qtdV;
      } else {
        for (let i = 0; i < qtdV; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(matriz);
          const off = pVert * 3;
          trianglePositions[off] = v.x; trianglePositions[off + 1] = v.y; trianglePositions[off + 2] = v.z;
          pVert++;
          expandirBloco(lim, trianglePositions, off, 3, terreno);
        }
      }
      const idxArr = indice.array;
      if (base === 0 && inicio === 0 && idxArr instanceof Uint32Array && fim <= idxArr.length) {
        triangleIndices.set(idxArr.subarray(0, fim), pIdx);
        pIdx += fim;
      } else {
        for (let i = inicio; i < fim; i++) triangleIndices[pIdx++] = base + (idxArr[i] as number);
      }
    } else {
      for (let i = inicio; i < fim; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(matriz);
        const off = pVert * 3;
        trianglePositions[off] = v.x; trianglePositions[off + 1] = v.y; trianglePositions[off + 2] = v.z;
        triangleIndices[pIdx++] = pVert++;
        expandirBloco(lim, trianglePositions, off, 3, terreno);
      }
    }
  };

  for (const o of objetos) {
    const terreno = opcoes.doTerreno(o);
    if (o instanceof THREE.LineSegments) {
      const pos = o.geometry.getAttribute('position');
      if (!pos) continue;
      const { inicio, fim } = arestasDesenhadas(o, pos);
      const count = fim - inicio;
      if (count <= 0) continue;
      const el = o.matrixWorld.elements;
      const ident = ehMatrizIdentidade(el);
      const direto = !(pos instanceof THREE.InterleavedBufferAttribute) && pos.itemSize === 3 && pos.array instanceof Float32Array;
      if (direto && ident) {
        const src = (pos.array as Float32Array).subarray(inicio * 3, fim * 3);
        edges.set(src, pEdge);
        expandirBloco(lim, edges, pEdge, count * 3, terreno);
        pEdge += count * 3;
      } else if (direto && inicio === 0) {
        transformarBloco(pos.array as Float32Array, edges, pEdge, count, el, lim, terreno);
        pEdge += count * 3;
      } else {
        for (let i = inicio; i < fim; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
          edges[pEdge] = v.x; edges[pEdge + 1] = v.y; edges[pEdge + 2] = v.z;
          expandirBloco(lim, edges, pEdge, 3, terreno);
          pEdge += 3;
        }
      }
      continue;
    }
    const pos = o.geometry.getAttribute('position');
    if (!pos || pos.count === 0) continue;
    const indice = o.geometry.index;
    if (o instanceof THREE.InstancedMesh) {
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        combinada.multiplyMatrices(o.matrixWorld, m);
        emitirMalha(o, pos, indice, combinada, terreno);
      }
    } else {
      emitirMalha(o, pos, indice, o.matrixWorld, terreno);
    }
  }

  for (const b of extra?.lotes ?? []) {
    const vCnt = Math.floor(b.positions.length / 3);
    const iCnt = Math.floor(b.indices.length / 3) * 3;
    if (vCnt === 0 || iCnt === 0) continue;
    const base = pVert;
    const dstOff = pVert * 3;
    if (b.positions instanceof Float32Array) trianglePositions.set(b.positions.subarray(0, vCnt * 3), dstOff);
    else for (let i = 0; i < vCnt * 3; i++) trianglePositions[dstOff + i] = b.positions[i]!;
    expandirBloco(lim, trianglePositions, dstOff, vCnt * 3, false);
    pVert += vCnt;
    for (let i = 0; i < iCnt; i++) triangleIndices[pIdx++] = base + b.indices[i]!;
  }

  if (boxPos && boxV > 0 && boxI > 0) {
    const boxArr = boxPos.array as Float32Array;
    const boxIdxArr = boxIdx ? boxIdx.array : null;
    for (const col of extra?.instancias ?? []) {
      const reps = Math.floor(col.matrizes.length / 16);
      for (let r = 0; r < reps; r++) {
        const base = pVert;
        transformarBloco(boxArr, trianglePositions, pVert * 3, boxV, col.matrizes.subarray(r * 16, r * 16 + 16), lim, false);
        pVert += boxV;
        if (boxIdxArr) {
          for (let i = 0; i < boxI; i++) triangleIndices[pIdx++] = base + (boxIdxArr[i] as number);
        } else {
          for (let i = 0; i < boxI; i++) triangleIndices[pIdx++] = base + i;
        }
      }
    }
  }

  if (extra?.arestas && extra.arestas.length >= 6) {
    const cnt = Math.floor(extra.arestas.length / 3) * 3;
    edges.set(extra.arestas.subarray(0, cnt), pEdge);
    expandirBloco(lim, edges, pEdge, cnt, false);
    pEdge += cnt;
  }

  const { box, boxEdificacao } = finalizarLimites(lim);
  return {
    trianglePositions,
    triangleIndices,
    edges,
    box,
    ...(boxEdificacao ? { boxEdificacao } : {}),
  };
}

/**
 * Três vértices por triângulo, na ordem dos índices: é como a cena inteira sai (a silhueta das redes lê as posições em
 * sequência, sem olhar os índices).
 */
export function emTresVerticesPorTriangulo(v: VetoresParte): VetoresParte {
  const n = v.triangleIndices.length;
  const trianglePositions = new Float32Array(n * 3);
  const triangleIndices = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const s = v.triangleIndices[i]! * 3;
    trianglePositions[i * 3] = v.trianglePositions[s]!;
    trianglePositions[i * 3 + 1] = v.trianglePositions[s + 1]!;
    trianglePositions[i * 3 + 2] = v.trianglePositions[s + 2]!;
    triangleIndices[i] = i;
  }
  return { ...v, trianglePositions, triangleIndices };
}
