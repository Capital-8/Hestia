import * as THREE from 'three';
import type { PlanoDaCaixa } from '@hestia/model';
import { recorteDoPick } from '../caixaCorte/pick.ts';
import { idDoProjetoDoPick } from '@hestia/engine';
import type { Id } from '@hestia/model';
import type { ElementRange } from './solids.ts';
import { pecaPassa, type PecaDeElemento } from './geometriaNaCaixa3d.ts';
import { donosDasInstancias } from './pickVegetacao3d.ts';

/**
 * Seleção por caixa na vista 3D (arrasto com Selecionar e Ctrl+A). Função pura: lê a cena e a câmera, não muda nada.
 *
 * Vale a GEOMETRIA projetada: janela (arrasto da esquerda para a direita) só pega o que está inteiro dentro do retângulo;
 * cruzamento (da direita para a esquerda) pega o que está dentro ou cujos triângulos, recortados no plano próximo, tocam o
 * retângulo. A caixa 3D de cada elemento (caixa local em cache por versão da geometria, levada ao mundo) serve só de
 * atalho: fora do retângulo, o elemento sai; inteira dentro, entra; só o que fica na borda passa pelos triângulos.
 * Um elemento que cruza o plano próximo da câmera fica de fora da janela. A vegetação instanciada entra por instância.
 */

/** Janela (dentro do retângulo) ou cruzamento (toca o retângulo), como na planta e no corte. */
export type ModoSelecaoPorCaixa3d = 'janela' | 'cruzamento';

/** Retângulo em coordenadas normalizadas do dispositivo (−1..1), com `x0`/`y0` nas pontas do arrasto. */
export interface RetanguloNdc {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Abaixo disto o canto está no plano da câmera ou atrás dela (w da projeção). */
const W_MINIMO = 1e-9;

// ---- caixas locais por elemento, por malha (cache por versão da geometria) ----

/** Caixas locais dos elementos de uma malha: `ids[i]` tem a caixa `caixas[6i .. 6i+5]` = minx, miny, minz, maxx, maxy, maxz. */
export interface CaixasDaMalha {
  ids: Id[];
  caixas: Float32Array;
  faixas: ElementRange[][];
}

/**
 * Caixa local de cada elemento a partir das faixas: a união dos vértices de todos os intervalos do índice do elemento.
 * Pura (sem three.js). Elemento sem vértices fica com min > max (vazia). `posicao` é o array de posições (`passo` números
 * por vértice, a partir de `deslocamento`).
 */
export function caixasPorElemento(faixas: readonly ElementRange[], indice: ArrayLike<number>, posicao: ArrayLike<number>, passo = 3, deslocamento = 0): CaixasDaMalha {
  const slot = new Map<Id, number>();
  const ids: Id[] = [];
  const porElemento: ElementRange[][] = [];
  for (const r of faixas) {
    let s = slot.get(r.id);
    if (s === undefined) {
      s = ids.length;
      slot.set(r.id, s);
      ids.push(r.id);
      porElemento.push([]);
    }
    porElemento[s]!.push(r);
  }
  const caixas = new Float32Array(ids.length * 6);
  for (let i = 0; i < ids.length; i++) {
    caixas[6 * i] = caixas[6 * i + 1] = caixas[6 * i + 2] = Infinity;
    caixas[6 * i + 3] = caixas[6 * i + 4] = caixas[6 * i + 5] = -Infinity;
  }
  for (const r of faixas) {
    const b = 6 * slot.get(r.id)!;
    let x0 = caixas[b]!;
    let y0 = caixas[b + 1]!;
    let z0 = caixas[b + 2]!;
    let x1 = caixas[b + 3]!;
    let y1 = caixas[b + 4]!;
    let z1 = caixas[b + 5]!;
    const fim = Math.min(r.start + r.count, indice.length);
    for (let k = r.start; k < fim; k++) {
      const o = indice[k]! * passo + deslocamento;
      const x = posicao[o]!;
      const y = posicao[o + 1]!;
      const z = posicao[o + 2]!;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    caixas[b] = x0;
    caixas[b + 1] = y0;
    caixas[b + 2] = z0;
    caixas[b + 3] = x1;
    caixas[b + 4] = y1;
    caixas[b + 5] = z1;
  }
  return { ids, caixas, faixas: porElemento };
}

interface CacheDasCaixas {
  versao: number;
  faixas: ElementRange[];
  dados: CaixasDaMalha;
}

const cacheDasMalhas = new WeakMap<THREE.BufferGeometry, CacheDasCaixas>();

/** Caixas locais dos elementos da malha, em cache por versão da geometria e lista de faixas. `null` sem posição. */
function caixasDaMalha(geo: THREE.BufferGeometry, index: THREE.BufferAttribute, faixas: ElementRange[]): CaixasDaMalha | null {
  const versao = Number(geo.userData.versao ?? 0);
  const guardado = cacheDasMalhas.get(geo);
  if (guardado && guardado.versao === versao && guardado.faixas === faixas) return guardado.dados;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
  if (!pos) return null;
  const intercalado = (pos as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute === true;
  const array = pos.array as ArrayLike<number>;
  const passo = intercalado ? (pos as THREE.InterleavedBufferAttribute).data.stride : pos.itemSize;
  const deslocamento = intercalado ? (pos as THREE.InterleavedBufferAttribute).offset : 0;
  const dados = caixasPorElemento(faixas, index.array as ArrayLike<number>, array, passo, deslocamento);
  cacheDasMalhas.set(geo, { versao, faixas, dados });
  return dados;
}

// ---- acúmulo no mundo e projeção (arrays tipados) ----

/** Caixas no mundo, unidas por id entre as malhas: `ids[i]` tem `mundo[6i .. 6i+5]`. */
class CaixasNoMundo {
  ids: Id[] = [];
  mundo = new Float64Array(6 * 256);
  private slot = new Map<Id, number>();
  /** Peças (geometria + matriz) de cada elemento, para o teste exato dos que ficam na borda. */
  pecas: PecaDeElemento[][] = [];

  peca(id: Id, p: PecaDeElemento): void {
    const s = this.slot.get(id)!;
    (this.pecas[s] ??= []).push(p);
  }

  /** Une a caixa (min, max) ao elemento `id`. */
  unir(id: Id, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const s = this.slot.get(id);
    if (s === undefined) {
      const novo = this.ids.length;
      this.slot.set(id, novo);
      this.ids.push(id);
      if (6 * (novo + 1) > this.mundo.length) {
        const maior = new Float64Array(this.mundo.length * 2);
        maior.set(this.mundo);
        this.mundo = maior;
      }
      const n = 6 * novo;
      this.mundo[n] = x0;
      this.mundo[n + 1] = y0;
      this.mundo[n + 2] = z0;
      this.mundo[n + 3] = x1;
      this.mundo[n + 4] = y1;
      this.mundo[n + 5] = z1;
      return;
    }
    const n = 6 * s;
    const m = this.mundo;
    if (x0 < m[n]!) m[n] = x0;
    if (y0 < m[n + 1]!) m[n + 1] = y0;
    if (z0 < m[n + 2]!) m[n + 2] = z0;
    if (x1 > m[n + 3]!) m[n + 3] = x1;
    if (y1 > m[n + 4]!) m[n + 4] = y1;
    if (z1 > m[n + 5]!) m[n + 5] = z1;
  }

  get quantidade(): number {
    return this.ids.length;
  }
}

/** Caixa local `i` levada ao mundo pela matriz `e` (16 números, coluna a coluna): o envolvente dos 8 cantos. Escreve em `saida[0..5]`. */
function caixaNoMundo(e: ArrayLike<number>, caixas: Float32Array, i: number, saida: Float64Array): void {
  let x0 = Infinity;
  let y0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let z1 = -Infinity;
  const b = 6 * i;
  for (let c = 0; c < 8; c++) {
    const x = caixas[b + (c & 1 ? 3 : 0)]!;
    const y = caixas[b + (c & 2 ? 4 : 1)]!;
    const z = caixas[b + (c & 4 ? 5 : 2)]!;
    const w = 1 / (e[3]! * x + e[7]! * y + e[11]! * z + e[15]!);
    const X = (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) * w;
    const Y = (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) * w;
    const Z = (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!) * w;
    if (X < x0) x0 = X;
    if (X > x1) x1 = X;
    if (Y < y0) y0 = Y;
    if (Y > y1) y1 = Y;
    if (Z < z0) z0 = Z;
    if (Z > z1) z1 = Z;
  }
  saida[0] = x0;
  saida[1] = y0;
  saida[2] = z0;
  saida[3] = x1;
  saida[4] = y1;
  saida[5] = z1;
}

/**
 * Índices (em ordem) das caixas do mundo (`mundo`, 6 números por caixa) cuja projeção com `pv` (projeção × vista, 16 números
 * coluna a coluna) passa no retângulo `r` (já normalizado), conforme o modo. Pura e sem alocação por caixa.
 */
export function indicesNaCaixaDaTela(mundo: ArrayLike<number>, quantidade: number, pv: ArrayLike<number>, r: RetanguloNdc, modo: ModoSelecaoPorCaixa3d): number[] {
  const out: number[] = [];
  for (let i = 0; i < quantidade; i++) {
    const b = 6 * i;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let frente = 0;
    for (let c = 0; c < 8; c++) {
      const x = mundo[b + (c & 1 ? 3 : 0)]!;
      const y = mundo[b + (c & 2 ? 4 : 1)]!;
      const z = mundo[b + (c & 4 ? 5 : 2)]!;
      const w = pv[3]! * x + pv[7]! * y + pv[11]! * z + pv[15]!;
      if (w <= W_MINIMO) continue;
      frente++;
      const nx = (pv[0]! * x + pv[4]! * y + pv[8]! * z + pv[12]!) / w;
      const ny = (pv[1]! * x + pv[5]! * y + pv[9]! * z + pv[13]!) / w;
      if (nx < x0) x0 = nx;
      if (nx > x1) x1 = nx;
      if (ny < y0) y0 = ny;
      if (ny > y1) y1 = ny;
    }
    // Todos os cantos atrás da câmera: fora. Cantos atrás não têm projeção: o envolvente é o dos da frente e a caixa não
    // está inteira na frente (entra no cruzamento, não na janela).
    if (frente === 0) continue;
    if (frente < 8) {
      // Com cantos atrás, o envolvente dos da frente não limita a projeção: no cruzamento é candidato (a geometria decide).
      if (modo === 'cruzamento') out.push(i);
      continue;
    }
    const toca = x1 >= r.x0 && x0 <= r.x1 && y1 >= r.y0 && y0 <= r.y1;
    const dentro = x0 >= r.x0 && x1 <= r.x1 && y0 >= r.y0 && y1 <= r.y1;
    if (modo === 'janela' ? dentro : toca) out.push(i);
  }
  return out;
}

/**
 * Ids dos elementos da cena cuja geometria projetada passa no retângulo, conforme o modo. Só entram elementos visíveis:
 * a malha e os ancestrais têm de estar `visible`, exceto as malhas de picking das caixas instanciadas (`userData.caixasPick`),
 * que ficam invisíveis de propósito e valem como visíveis quando o grupo do nível está visível. Malhas sem `userData.ranges`
 * (e sem instâncias de vegetação) são ignoradas. Ordem: a da primeira aparição na cena.
 */
export function idsNaCaixaDaTela(
  scene: THREE.Object3D,
  camera: THREE.Camera,
  retanguloNdc: RetanguloNdc,
  modo: ModoSelecaoPorCaixa3d,
): Id[] {
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const acumulado = new CaixasNoMundo();
  const caixa = new Float64Array(6);
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const donos = donosDasInstancias(mesh);
    if (donos) {
      if (visivelNaCena(mesh)) unirInstancias(mesh as THREE.InstancedMesh, donos, acumulado, caixa);
      return;
    }
    const faixas = mesh.userData.ranges as ElementRange[] | undefined;
    const geo = mesh.geometry as THREE.BufferGeometry | undefined;
    const index = geo?.index;
    if (!faixas || !index || !geo || !faixas.length) return;
    if (!visivelNaCena(mesh)) return;
    const locais = caixasDaMalha(geo, index, faixas);
    if (!locais) return;
    const e = mesh.matrixWorld.elements;
    const identidade = ehIdentidade(e);
    const c = locais.caixas;
    for (let i = 0; i < locais.ids.length; i++) {
      const b = 6 * i;
      if (c[b]! > c[b + 3]!) continue;
      const id = locais.ids[i]!;
      if (identidade) acumulado.unir(id, c[b]!, c[b + 1]!, c[b + 2]!, c[b + 3]!, c[b + 4]!, c[b + 5]!);
      else {
        caixaNoMundo(e, c, i, caixa);
        acumulado.unir(id, caixa[0]!, caixa[1]!, caixa[2]!, caixa[3]!, caixa[4]!, caixa[5]!);
      }
      acumulado.peca(id, { geometria: geo, matriz: e, faixas: locais.faixas[i]! });
    }
  });

  const pv = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
  const r = normalizado(retanguloNdc);
  const inteiros = new Set(indicesNaCaixaDaTela(acumulado.mundo, acumulado.quantidade, pv, r, 'janela'));
  const candidatos = indicesNaCaixaDaTela(acumulado.mundo, acumulado.quantidade, pv, r, 'cruzamento');
  // Com a caixa de corte, o que está inteiro fora dela não se vê: não entra.
  const corte = recorteDoPick(scene);
  const dentroDe = candidatos.filter((i) => {
    if (corte && !caixaAlcanca(corte, acumulado.mundo, 6 * i)) return false;
    if (inteiros.has(i)) return true;
    const pecas = acumulado.pecas[i]!;
    return modo === 'janela' ? pecas.every((p) => pecaPassa(p, pv, r, modo)) : pecas.some((p) => pecaPassa(p, pv, r, modo));
  });
  // A esquadria virtual da cortina (ADR 0056 §7.6) conta como a parede dela: a seleção só guarda ids do projeto.
  return [...new Set(dentroDe.map((i) => idDoProjetoDoPick(acumulado.ids[i]!)))];
}

/** A caixa do elemento (6 números a partir de `b`) alcança o lado de dentro de todos os planos? */
function caixaAlcanca(planos: readonly PlanoDaCaixa[], m: Float64Array, b: number): boolean {
  return planos.every((q) => q.nx * m[b + (q.nx > 0 ? 3 : 0)]! + q.ny * m[b + (q.ny > 0 ? 4 : 1)]! + q.nz * m[b + (q.nz > 0 ? 5 : 2)]! + q.c >= 0);
}

/** Cada instância da vegetação é uma peça do dono dela (planta, espalhamento ou trepadeira). */
function unirInstancias(mesh: THREE.InstancedMesh, donos: readonly Id[], acumulado: CaixasNoMundo, caixa: Float64Array): void {
  const geo = mesh.geometry;
  if (!geo.index) return;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const local = new Float32Array([min.x, min.y, min.z, max.x, max.y, max.z]);
  const faixas: ElementRange[] = [{ id: '' as Id, start: 0, count: geo.index.count }];
  const instancia = new THREE.Matrix4();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, instancia);
    const m = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, instancia).elements;
    caixaNoMundo(m, local, 0, caixa);
    acumulado.unir(donos[i]!, caixa[0]!, caixa[1]!, caixa[2]!, caixa[3]!, caixa[4]!, caixa[5]!);
    acumulado.peca(donos[i]!, { geometria: geo, matriz: m, faixas });
  }
}

function ehIdentidade(e: ArrayLike<number>): boolean {
  for (let i = 0; i < 16; i++) if (e[i] !== (i % 5 === 0 ? 1 : 0)) return false;
  return true;
}

/** Visível na cena: a própria malha (salvo a de picking das caixas) e todos os ancestrais. */
function visivelNaCena(mesh: THREE.Object3D): boolean {
  if (!mesh.visible && mesh.userData.caixasPick !== true) return false;
  for (let p: THREE.Object3D | null = mesh.parent; p; p = p.parent) {
    if (!p.visible) return false;
  }
  return true;
}

/** Retângulo com `x0 ≤ x1` e `y0 ≤ y1`, a partir das pontas do arrasto. */
function normalizado(r: RetanguloNdc): RetanguloNdc {
  return { x0: Math.min(r.x0, r.x1), y0: Math.min(r.y0, r.y1), x1: Math.max(r.x0, r.x1), y1: Math.max(r.y0, r.y1) };
}
