import * as THREE from 'three';
import type { GraphicsCategory, Id, Project } from '@hestia/model';
import type { BaseDeArestasLote, LoteSolido, SolidBatch } from './solids.ts';
import { arestasDeParede, arestasPorAngulo } from './arestasRapidas3d.ts';

/**
 * Juntada dos lotes de um nível em malhas (desempenho 3D): cada grupo de categoria e material vira uma malha só, em vez de
 * uma por lote. A cena paga uma chamada de desenho por malha, então juntar reduz o trabalho da GPU e da CPU. As faixas de
 * elemento (`ids`, decisão 0016) são deslocadas pelo que já foi juntado: o picking e o realce continuam achando o elemento
 * pelo triângulo, sem mudar `pick3d.ts`.
 */

/** Chave do grupo: a categoria (visibilidade e substituição, decisão 0015) e o material. */
export function chaveDoLote(b: LoteSolido): string {
  return `${b.category}|${b.materialId}`;
}

/** Lote sem triângulo não gera malha nem arestas. */
const comTriangulos = (b: LoteSolido): boolean => b.indices.length > 0;

/** Agrupa os lotes com triângulos pela chave, na ordem da primeira aparição. */
export function agruparLotes<T extends LoteSolido>(lotes: readonly T[]): Map<string, T[]> {
  const grupos = new Map<string, T[]>();
  for (const b of lotes) {
    if (!comTriangulos(b)) continue;
    const k = chaveDoLote(b);
    const g = grupos.get(k);
    if (g) g.push(b);
    else grupos.set(k, [b]);
  }
  return grupos;
}

/**
 * Um lote só com os lotes dados (mesma categoria e material). Os índices de vértice saem deslocados pelos vértices já
 * juntados, e as faixas de elemento pelos índices já juntados (as faixas contam índices, não triângulos).
 */
export function juntarLote(fontes: readonly SolidBatch[]): SolidBatch;
export function juntarLote(fontes: readonly LoteSolido[]): LoteSolido;
export function juntarLote(fontes: readonly LoteSolido[]): LoteSolido {
  // Vetores do tamanho final e preenchidos por posição: milhões de `push` um a um (guarda-corpos, escadas) eram o maior custo da juntada.
  let nPos = 0;
  let nNor = 0;
  let nIdx = 0;
  for (const f of fontes) {
    nPos += f.positions.length;
    nNor += f.normals?.length ?? 0;
    nIdx += f.indices.length;
  }
  // Sem normais em alguma fonte (genéricos, sombreamento chapado no shader), o lote juntado também não tem.
  const comNormais = fontes.every((f) => f.normals);
  const comUvs = fontes.every((f) => f.uvs !== undefined && f.uvs.length === (f.positions.length / 3) * 2);
  const todasTipadas = fontes.every((f) => ArrayBuffer.isView(f.positions) && (!comNormais || ArrayBuffer.isView(f.normals)) && ArrayBuffer.isView(f.indices));
  const positions = todasTipadas ? new Float32Array(nPos) : new Array<number>(nPos);
  const normals = todasTipadas ? new Float32Array(comNormais ? nNor : 0) : new Array<number>(comNormais ? nNor : 0);
  const uvs = todasTipadas ? new Float32Array(comUvs ? (nPos / 3) * 2 : 0) : new Array<number>(comUvs ? (nPos / 3) * 2 : 0);
  const indices = todasTipadas ? new Uint32Array(nIdx) : new Array<number>(nIdx);
  const ids: SolidBatch['ids'] = [];
  const arestasBase: NonNullable<LoteSolido['arestasBase']>[number][] = [];
  let p = 0;
  let n = 0;
  let u = 0;
  let k = 0;
  for (const f of fontes) {
    const vBase = p / 3;
    const iBase = k;
    if (todasTipadas) {
      (positions as Float32Array).set(f.positions as Float32Array, p);
      p += f.positions.length;
      if (comNormais) {
        (normals as Float32Array).set(f.normals as Float32Array, n);
        n += f.normals!.length;
      }
      if (comUvs && ArrayBuffer.isView(f.uvs)) {
        (uvs as Float32Array).set(f.uvs as Float32Array, u);
        u += f.uvs!.length;
      } else if (comUvs) {
        for (let j = 0; j < f.uvs!.length; j++) uvs[u++] = f.uvs![j]!;
      }
      if (vBase === 0) {
        (indices as Uint32Array).set(f.indices as Uint32Array, k);
        k += f.indices.length;
      } else {
        for (let j = 0; j < f.indices.length; j++) indices[k++] = f.indices[j]! + vBase;
      }
    } else {
      for (let j = 0; j < f.positions.length; j++) positions[p++] = f.positions[j]!;
      if (comNormais) for (let j = 0; j < f.normals!.length; j++) normals[n++] = f.normals![j]!;
      if (comUvs) for (let j = 0; j < f.uvs!.length; j++) uvs[u++] = f.uvs![j]!;
      for (let j = 0; j < f.indices.length; j++) indices[k++] = f.indices[j]! + vBase;
    }
    for (const r of f.ids) ids.push({ id: r.id, start: r.start + iBase, count: r.count });
    if (f.arestasBase) arestasBase.push(...f.arestasBase);
  }
  return { materialId: fontes[0]!.materialId, category: fontes[0]!.category, positions, ...(comNormais ? { normals } : {}), ...(comUvs ? { uvs } : {}), indices, ids, ...(arestasBase.length ? { arestasBase } : {}) };
}

/** Os lotes juntados por chave: um lote por grupo (ver `agruparLotes`). Lotes vazios saem. */
export function juntarLotes(lotes: readonly SolidBatch[]): SolidBatch[];
export function juntarLotes(lotes: readonly LoteSolido[]): LoteSolido[];
export function juntarLotes(lotes: readonly LoteSolido[]): LoteSolido[] {
  return [...agruparLotes(lotes).values()].map((g) => juntarLote(g));
}

/** Geometria de um lote (posições, normais e índices), pronta para a malha sem cópia desnecessária de TypedArrays. */
export function geometriaDoLote(b: LoteSolido): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = b.positions instanceof Float32Array ? b.positions : new Float32Array(b.positions);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (b.normals) {
    const nor = b.normals instanceof Float32Array ? b.normals : new Float32Array(b.normals);
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  }
  if (b.uvs !== undefined) {
    const uv = b.uvs instanceof Float32Array ? b.uvs : new Float32Array(b.uvs);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  const idx = b.indices instanceof Uint32Array ? b.indices : new Uint32Array(b.indices);
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

/**
 * Orçamento de arestas dos objetos genéricos (malhas importadas, ex.: IFC): acima deste total de triângulos genéricos numa chamada,
 * os genéricos ficam SEM arestas por ângulo (sombreamento chapado continua). Modelos importados de dezenas de milhões de triângulos
 * gastavam segundos na thread principal só nas arestas; paredes, lajes, escadas e demais categorias não são afetadas, e modelos
 * abaixo do limite saem idênticos.
 */
export const ORCAMENTO_TRIANGULOS_GENERICOS = 1_500_000;

/** Triângulos dos lotes da categoria genérico. */
export function trianguloDosGenericos(lotes: readonly LoteSolido[]): number {
  let n = 0;
  for (const b of lotes) if (b.category === 'generic') n += Math.floor(b.indices.length / 3);
  return n;
}

/** Triângulos dos elementos genéricos do projeto inteiro (todos os níveis). Resultado em cache por referência de `elements`. */
const trianguloDosGenericosDoProjeto = new WeakMap<object, number>();

/**
 * Decide o orçamento de arestas dos genéricos do PROJETO (não de um nível): `true` quando a soma dos triângulos dos genéricos
 * de todos os níveis passa de `ORCAMENTO_TRIANGULOS_GENERICOS`. Nesse caso nenhum lote genérico ganha arestas por ângulo, em
 * nenhum nível. Custa O(n) só na primeira vez para cada `elements`; as chamadas seguintes com a mesma referência são O(1).
 */
export function genericosAcimaDoOrcamento(elements: Project['elements']): boolean {
  let total = trianguloDosGenericosDoProjeto.get(elements);
  if (total === undefined) {
    total = 0;
    for (const e of Object.values(elements)) if (e.kind === 'generic') total += Math.floor(e.mesh.indices.length / 3);
    trianguloDosGenericosDoProjeto.set(elements, total);
  }
  return total > ORCAMENTO_TRIANGULOS_GENERICOS;
}

/**
 * Ângulo mínimo entre duas faces para o telhado desenhar a aresta (graus). Bem abaixo do das outras peças: em um telhado de
 * inclinação baixa, o espigão e o rincão (águas furtadas) formam entre as águas um ângulo MENOR que o da cumeeira (que soma
 * o dobro da inclinação): a 30% o espigão de um telhado retangular dá 23°, e a 10% dá 14°, e com o limite de 28° das outras
 * peças ele sumia, deixando só o sombreado da junção. A discretização de um telhado em arco dá facetas de até 7,5°
 * (`ROOF_ARC_STEP_DEG`), então 8° não desenha linhas nas curvas.
 */
export const ANGULO_ARESTA_TELHADO = 8;

/**
 * Arestas dos lotes dados, numa geometria só. Cada lote gera as arestas da sua própria geometria (com o mesmo ângulo de
 * antes), para que as juntas entre peças continuem desenhadas. Sem triângulos, devolve null.
 *
 * `semGenericos` (opcional): quando definido, manda — `true` pula todos os lotes genéricos, `false` os mantém (a cena passa
 * a decisão do PROJETO, `genericosAcimaDoOrcamento`). Quando omitido, a decisão é por chamada, pelo total de `lotes` (o
 * comportamento de antes, para quem chama com um conjunto só).
 */
/** Contador de diagnóstico (testes): quantas vezes as arestas de uma malha base foram calculadas de fato. */
export const estatisticasArestasBase = { calculos: 0 };

/** Cache interno de arestas em Float32Array por base e limiar (evita leitura/cópia de number[] gigante). */
const cacheArestasBaseF32 = new WeakMap<BaseDeArestasLote, Map<number, Float32Array>>();

/** Arestas da malha base local para o ângulo pedido, calculadas uma vez e guardadas em Float32Array. */
function arestasDaBase(base: BaseDeArestasLote, limiar: number): Float32Array {
  let porLimiar = cacheArestasBaseF32.get(base);
  if (!porLimiar) {
    porLimiar = new Map();
    cacheArestasBaseF32.set(base, porLimiar);
  }
  let f32 = porLimiar.get(limiar);
  if (!f32) {
    let a = base.cache.get(limiar);
    if (!a) {
      a = arestasPorAngulo(base.posicoes, base.indices ?? null, limiar, base.normais);
      base.cache.set(limiar, a);
      estatisticasArestasBase.calculos++;
    }
    f32 = Float32Array.from(a);
    porLimiar.set(limiar, f32);
  }
  return f32;
}

class BufferFloat32 {
  buf = new Float32Array(1024);
  len = 0;

  garantir(extra: number): void {
    const nec = this.len + extra;
    if (nec <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < nec) cap *= 2;
    const novo = new Float32Array(cap);
    novo.set(this.buf.subarray(0, this.len));
    this.buf = novo;
  }

  pushArray(arr: ArrayLike<number>): void {
    const n = arr.length;
    if (n === 0) return;
    this.garantir(n);
    this.buf.set(arr, this.len);
    this.len += n;
  }

  finish(): Float32Array {
    return this.buf.slice(0, this.len);
  }
}

/** Empilha as arestas locais transformadas pela matriz 4×4 coluna-maior da instância (uma reserva por chamada). */
function empilharArestasTransformadas(pos: BufferFloat32, a: Float32Array, m: ArrayLike<number>): void {
  const n = a.length - (a.length % 3);
  if (n <= 0) return;
  pos.garantir(n);
  const buf = pos.buf;
  let len = pos.len;
  const m0 = m[0] ?? 1, m1 = m[1] ?? 0, m2 = m[2] ?? 0;
  const m4 = m[4] ?? 0, m5 = m[5] ?? 1, m6 = m[6] ?? 0;
  const m8 = m[8] ?? 0, m9 = m[9] ?? 0, m10 = m[10] ?? 1;
  const m12 = m[12] ?? 0, m13 = m[13] ?? 0, m14 = m[14] ?? 0;
  for (let i = 0; i < n; i += 3) {
    const x = a[i]!;
    const y = a[i + 1]!;
    const z = a[i + 2]!;
    buf[len++] = m0 * x + m4 * y + m8 * z + m12;
    buf[len++] = m1 * x + m5 * y + m9 * z + m13;
    buf[len++] = m2 * x + m6 * y + m10 * z + m14;
  }
  pos.len = len;
}

export function arestasDosLotes(lotes: readonly LoteSolido[], angulo: number, semGenericos?: boolean): THREE.BufferGeometry | null {
  const pos = new BufferFloat32();
  const pularGenericos = semGenericos ?? trianguloDosGenericos(lotes) > ORCAMENTO_TRIANGULOS_GENERICOS;
  for (const b of lotes) {
    if (!comTriangulos(b)) continue;
    if (pularGenericos && b.category === 'generic') continue;
    const limiar = b.category === 'roof' ? Math.min(angulo, ANGULO_ARESTA_TELHADO) : angulo;
    if (b.arestasBase && b.arestasBase.length > 0) {
      // Peças de componente: arestas calculadas uma vez na malha base por tipo e aplicadas por matriz; nada de hash por instância.
      for (const e of b.arestasBase) empilharArestasTransformadas(pos, arestasDaBase(e.base, limiar), e.matriz);
      continue;
    }
    // Mesmo critério e mesma saída do `THREE.EdgesGeometry`, sem o texto por vértice (ver `arestasRapidas3d.ts`).
    pos.pushArray(b.category === 'wall' ? arestasDeParede(b.positions, b.indices, limiar) : arestasPorAngulo(b.positions, b.indices, limiar));
  }
  if (pos.len === 0) return null;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos.finish(), 3));
  return out;
}

/** Lote de `loteDeGeometria`: buffers tipados nas posições/normais e índices em array comum (compatível com `setIndex`). */
export interface LoteDeGeometria extends LoteSolido {
  positions: Float32Array;
  normals: Float32Array;
  indices: number[];
}

/**
 * Lote de uma geometria indexada já no mundo do nível (ex.: a caixa de uma esquadria fixa, com a transformação do vão
 * aplicada), com uma faixa que cobre a geometria inteira para o elemento `id`. Usa buffers tipados nas posições e normais.
 */
export function loteDeGeometria(g: THREE.BufferGeometry, materialId: Id, category: GraphicsCategory, id: Id): LoteDeGeometria {
  const posicao = g.getAttribute('position');
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const normal = g.getAttribute('normal');
  const posArr = posicao.array instanceof Float32Array ? new Float32Array(posicao.array) : Float32Array.from(posicao.array);
  const norArr = normal.array instanceof Float32Array ? new Float32Array(normal.array) : Float32Array.from(normal.array);
  // `indices` fica como array comum: `BufferGeometry.setIndex` só reconhece `Array` (um `Uint32Array` solto é tratado
  // como atributo pronto e quebra quem lê `geometry.index.array`, como os conferidores de volume do perfil).
  let idxArr: number[];
  if (g.index) {
    const src = g.index.array;
    idxArr = new Array<number>(src.length);
    for (let i = 0; i < src.length; i++) idxArr[i] = src[i]!;
  } else {
    idxArr = new Array<number>(posicao.count);
    for (let i = 0; i < posicao.count; i++) idxArr[i] = i;
  }
  return {
    materialId,
    category,
    positions: posArr,
    normals: norArr,
    indices: idxArr,
    ids: [{ id, start: 0, count: idxArr.length }],
  };
}
