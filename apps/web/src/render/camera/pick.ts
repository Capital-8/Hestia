/**
 * Raycast CPU da navegação livre (W28-C1) contra a `SceneSnapshot` enviada ao render.
 *
 * O índice é um BVH de triângulos em **espaço de mundo**: as posições de cada entidade visível são
 * transformadas pela matriz 4×4 do snapshot e os índices recebem o deslocamento da entidade. Malhas
 * `shared` (só hash, arrays vazios) reaproveitam a geometria completa da mesma mensagem pelo hash.
 *
 * Custo: o BVH é construído **uma vez por versão de cena** (referência do snapshot; um delta cria
 * outra revisão) com divisão por mediana e folhas de 8 triângulos — O(T log T) na construção e
 * O(log T + k) por consulta. Alvo da ficha: < 2 ms por raio numa cena de 200 mil triângulos; a
 * construção fica fora do caminho do ponteiro (só acontece na primeira consulta após a revisão).
 *
 * Sem `three` de propósito: o app web não depende dele diretamente e o BVH existente de
 * `packages/render/src/model3d/triBvh.ts` trabalha no espaço local de uma malha. A estrutura aqui é
 * a mesma (mediana, folha 8, Möller–Trumbore dos dois lados), adaptada para a cena inteira.
 */

import type { SceneCamera, SceneEntity, SceneSnapshot, Vec3 } from '@hestia/plugin-api';
import { normalizar, produtoVetorial, somar, subtrair, vec3 } from './orbit.ts';

/** O que o índice precisa do snapshot (só a geometria e a versão). */
export type CenaPick = Pick<SceneSnapshot, 'entities' | 'revision'>;

export interface AcertoPick {
  /** Ponto no mundo (m). */
  ponto: Vec3;
  /** Distância ao longo do raio (m). */
  distancia: number;
  /** Entidade dona do triângulo atingido. */
  entidadeId: string;
  /**
   * Normal geométrica do triângulo (W28-C2), sem orientação garantida pela winding: os dois lados
   * são atingidos, então o chamador orienta contra o movimento. `normalizar` já devolve unitária.
   */
  normal: Vec3;
}

export interface RaioPick {
  origem: Vec3;
  direcao: Vec3;
}

const IDENTIDADE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const FOLHA = 8;

interface GeometriaLocal {
  positions: readonly number[];
  indices: readonly number[];
}

/** Matriz de colunas (como `scene.ts`/glTF) aplicada a um ponto local. */
function transformar(matriz: readonly number[], x: number, y: number, z: number): Vec3 {
  return {
    x: matriz[0]! * x + matriz[4]! * y + matriz[8]! * z + matriz[12]!,
    y: matriz[1]! * x + matriz[5]! * y + matriz[9]! * z + matriz[13]!,
    z: matriz[2]! * x + matriz[6]! * y + matriz[10]! * z + matriz[14]!,
  };
}

const temGeometria = (indices: readonly number[], positions: readonly number[]): boolean =>
  indices.length >= 3 && positions.length >= 9;

/** Mapa hash → geometria completa, para resolver entidades `shared` no mesmo snapshot. */
function geometriasPorHash(entities: readonly SceneEntity[]): Map<string, GeometriaLocal> {
  const mapa = new Map<string, GeometriaLocal>();
  for (const entidade of entities) {
    const malha = entidade.mesh;
    if (!malha || !temGeometria(malha.indices, malha.positions)) continue;
    if (!mapa.has(malha.hash)) mapa.set(malha.hash, { positions: malha.positions, indices: malha.indices });
  }
  return mapa;
}

/** BVH plano (mesma estrutura de `triBvh.ts`) sobre triângulos já em espaço de mundo. */
export class IndicePickCena {
  private cena: CenaPick | null = null;
  private positions = new Float32Array(0);
  private indices = new Uint32Array(0);
  private dono = new Uint32Array(0);
  private ids: string[] = [];
  private order = new Uint32Array(0);
  private bounds = new Float64Array(0);
  private esquerda = new Int32Array(0);
  private direita = new Int32Array(0);
  private primeiro = new Uint32Array(0);
  private quantidade = new Uint32Array(0);
  private triangulos = 0;
  /** Construções efetivas (diagnóstico/teste: uma por versão de cena). */
  construcoes = 0;

  /** Reaproveita o índice enquanto o snapshot for o mesmo objeto; nova revisão reconstrói. */
  atualizar(cena: CenaPick): void {
    if (this.cena === cena) return;
    this.cena = cena;
    this.construcoes += 1;
    this.construir(cena.entities);
  }

  /** Número de triângulos indexados (0 = cena sem geometria). */
  totalTriangulos(): number {
    return this.triangulos;
  }

  /**
   * Triângulo mais próximo atingido pelo raio. `direcao` não precisa vir normalizada (é normalizada
   * aqui); `maxDist` limita o alcance. Devolve `null` quando nada é atingido.
   */
  raio(origem: Vec3, direcao: Vec3, maxDist = Number.POSITIVE_INFINITY): AcertoPick | null {
    if (this.triangulos === 0 || !(maxDist > 0)) return null;
    const d = normalizar(direcao, vec3(0, 0, -1));
    const { positions, indices, order, bounds, esquerda, direita, primeiro, quantidade } = this;
    let melhor = maxDist;
    let melhorFace = -1;
    let melhorDono = -1;
    let melhorNormal: Vec3 = vec3(0, 0, 1);
    const pilha: number[] = [0];
    while (pilha.length) {
      const no = pilha.pop()!;
      if (!caixaAtingida(bounds, no, origem, d, melhor)) continue;
      if (esquerda[no] === -1) {
        const inicio = primeiro[no]!;
        const fim = inicio + quantidade[no]!;
        for (let i = inicio; i < fim; i++) {
          const face = order[i]!;
          const golpe = intersectarTriangulo(positions, indices, face, origem, d);
          if (golpe !== null && golpe.t < melhor) {
            melhor = golpe.t;
            melhorFace = face;
            melhorDono = this.dono[face]!;
            melhorNormal = golpe.normal;
          }
        }
      } else {
        pilha.push(esquerda[no]!, direita[no]!);
      }
    }
    if (melhorFace < 0) return null;
    return {
      ponto: somar(origem, { x: d.x * melhor, y: d.y * melhor, z: d.z * melhor }),
      distancia: melhor,
      entidadeId: this.ids[melhorDono] ?? '',
      normal: melhorNormal,
    };
  }

  private construir(entities: readonly SceneEntity[]): void {
    const geoms = geometriasPorHash(entities);
    const geometriaDa = (entidade: SceneEntity): GeometriaLocal | null => {
      const malha = entidade.mesh;
      if (!malha) return null;
      if (temGeometria(malha.indices, malha.positions)) return { positions: malha.positions, indices: malha.indices };
      return geoms.get(malha.hash) ?? null;
    };

    const visiveis = entities.filter((entidade) => entidade.visible !== false && geometriaDa(entidade) !== null);
    let vertices = 0;
    let triangulos = 0;
    for (const entidade of visiveis) {
      const geometria = geometriaDa(entidade)!;
      vertices += geometria.positions.length / 3;
      triangulos += Math.floor(geometria.indices.length / 3);
    }

    this.positions = new Float32Array(vertices * 3);
    this.indices = new Uint32Array(triangulos * 3);
    this.dono = new Uint32Array(triangulos);
    this.ids = [];
    this.triangulos = triangulos;

    let baseVertice = 0;
    let baseIndice = 0;
    let baseTriangulo = 0;
    for (const entidade of visiveis) {
      const geometria = geometriaDa(entidade)!;
      const matriz = entidade.transform.length === 16 ? entidade.transform : IDENTIDADE;
      const dono = this.ids.length;
      this.ids.push(entidade.id);
      const nVertices = geometria.positions.length / 3;
      for (let i = 0; i < nVertices; i++) {
        const p = transformar(matriz, geometria.positions[i * 3]!, geometria.positions[i * 3 + 1]!, geometria.positions[i * 3 + 2]!);
        const o = (baseVertice + i) * 3;
        this.positions[o] = p.x;
        this.positions[o + 1] = p.y;
        this.positions[o + 2] = p.z;
      }
      const nTriangulos = Math.floor(geometria.indices.length / 3);
      for (let t = 0; t < nTriangulos; t++) {
        const o = (baseTriangulo + t) * 3;
        this.indices[o] = baseVertice + geometria.indices[t * 3]!;
        this.indices[o + 1] = baseVertice + geometria.indices[t * 3 + 1]!;
        this.indices[o + 2] = baseVertice + geometria.indices[t * 3 + 2]!;
        this.dono[baseTriangulo + t] = dono;
      }
      baseVertice += nVertices;
      baseIndice += nTriangulos * 3;
      baseTriangulo += nTriangulos;
    }
    if (baseIndice !== this.indices.length) this.indices = this.indices.subarray(0, baseIndice);

    const maxNos = Math.max(1, triangulos * 2 - 1);
    this.order = new Uint32Array(triangulos);
    this.bounds = new Float64Array(maxNos * 6);
    this.esquerda = new Int32Array(maxNos);
    this.direita = new Int32Array(maxNos);
    this.primeiro = new Uint32Array(maxNos);
    this.quantidade = new Uint32Array(maxNos);
    if (triangulos === 0) return;
    this.construirNos();
  }

  private construirNos(): void {
    const { positions, indices, order, bounds, esquerda, direita, primeiro, quantidade } = this;
    const triangulos = this.triangulos;
    const centroides = new Float64Array(triangulos * 3);
    for (let t = 0; t < triangulos; t++) {
      order[t] = t;
      let x = 0;
      let y = 0;
      let z = 0;
      for (let k = 0; k < 3; k++) {
        const v = indices[t * 3 + k]! * 3;
        x += positions[v]!;
        y += positions[v + 1]!;
        z += positions[v + 2]!;
      }
      centroides[t * 3] = x / 3;
      centroides[t * 3 + 1] = y / 3;
      centroides[t * 3 + 2] = z / 3;
    }
    const chaves = new Float64Array(triangulos);
    let proximo = 0;
    const construir = (inicio: number, fim: number): number => {
      const no = proximo++;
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
      for (let i = inicio; i < fim; i++) {
        const t = order[i]!;
        const cx = centroides[t * 3]!;
        const cy = centroides[t * 3 + 1]!;
        const cz = centroides[t * 3 + 2]!;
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
      const b = no * 6;
      bounds[b] = minX;
      bounds[b + 1] = minY;
      bounds[b + 2] = minZ;
      bounds[b + 3] = maxX;
      bounds[b + 4] = maxY;
      bounds[b + 5] = maxZ;
      if (fim - inicio <= FOLHA) {
        esquerda[no] = -1;
        primeiro[no] = inicio;
        quantidade[no] = fim - inicio;
        return no;
      }
      const ex = cMaxX - cMinX;
      const ey = cMaxY - cMinY;
      const ez = cMaxZ - cMinZ;
      const eixo = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
      const meio = (inicio + fim) >> 1;
      for (let i = inicio; i < fim; i++) {
        const t = order[i]!;
        chaves[t] = centroides[t * 3 + eixo]!;
      }
      selecionar(order, chaves, inicio, fim - 1, meio);
      esquerda[no] = construir(inicio, meio);
      direita[no] = construir(meio, fim);
      return no;
    };
    construir(0, triangulos);
  }
}

/** Seleção de Wirth: põe em `order[k]` o elemento que ficaria ali numa ordenação por chave. */
function selecionar(order: Uint32Array, chave: Float64Array, lo: number, hi: number, k: number): void {
  let l = lo;
  let r = hi;
  while (l < r) {
    const x = chave[order[k]!]!;
    let i = l;
    let j = r;
    do {
      while (chave[order[i]!]! < x) i++;
      while (x < chave[order[j]!]!) j--;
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

function caixaAtingida(bounds: Float64Array, no: number, origem: Vec3, d: Vec3, maxDist: number): boolean {
  const b = no * 6;
  let tmin = 0;
  let tmax = maxDist;
  for (let eixo = 0; eixo < 3; eixo++) {
    const o = eixo === 0 ? origem.x : eixo === 1 ? origem.y : origem.z;
    const dir = eixo === 0 ? d.x : eixo === 1 ? d.y : d.z;
    const lo = bounds[b + eixo]!;
    const hi = bounds[b + 3 + eixo]!;
    if (dir === 0) {
      if (o < lo || o > hi) return false;
      continue;
    }
    const inv = 1 / dir;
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

function intersectarTriangulo(
  positions: Float32Array,
  indices: Uint32Array,
  face: number,
  origem: Vec3,
  d: Vec3,
): { t: number; normal: Vec3 } | null {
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
  const px = d.y * e2z - d.z * e2y;
  const py = d.z * e2x - d.x * e2z;
  const pz = d.x * e2y - d.y * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;
  const tx = origem.x - ax;
  const ty = origem.y - ay;
  const tz = origem.z - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return null;
  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
  if (v < 0 || u + v > 1) return null;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  if (!(t >= 0)) return null;
  return {
    t,
    normal: normalizar(vec3(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x)),
  };
}

/**
 * Raio da câmera por um pixel do buffer (perspectiva). `largura`/`altura` são do buffer da prévia,
 * não do tamanho CSS; a origem é `camera.position` e o centro da tela mira `camera.target`.
 */
export function raioDaCamera(
  camera: SceneCamera,
  xPx: number,
  yPx: number,
  larguraPx: number,
  alturaPx: number,
): RaioPick | null {
  if (!(larguraPx > 0) || !(alturaPx > 0) || !Number.isFinite(xPx) || !Number.isFinite(yPx)) return null;
  const frente = normalizar(subtrair(camera.target, camera.position), vec3(0, 0, -1));
  const direita = normalizar(produtoVetorial(frente, camera.up), vec3(1, 0, 0));
  const cima = normalizar(produtoVetorial(direita, frente), vec3(0, 0, 1));
  const tangente = Math.tan(camera.fovY / 2);
  const aspecto = larguraPx / alturaPx;
  const ndcX = ((2 * xPx) / larguraPx - 1) * tangente * aspecto;
  const ndcY = (1 - (2 * yPx) / alturaPx) * tangente;
  const direcao = normalizar(
    {
      x: frente.x + direita.x * ndcX + cima.x * ndcY,
      y: frente.y + direita.y * ndcX + cima.y * ndcY,
      z: frente.z + direita.z * ndcX + cima.z * ndcY,
    },
    frente,
  );
  return { origem: { ...camera.position }, direcao };
}

/** Raio da câmera + consulta no índice (constrói/reaproveita o BVH da versão). */
export function pontoSobPonteiro(
  camera: SceneCamera,
  cena: CenaPick | null,
  indice: IndicePickCena,
  xPx: number,
  yPx: number,
  larguraPx: number,
  alturaPx: number,
): AcertoPick | null {
  const raio = raioDaCamera(camera, xPx, yPx, larguraPx, alturaPx);
  if (!raio || !cena) return null;
  indice.atualizar(cena);
  return indice.raio(raio.origem, raio.direcao);
}
