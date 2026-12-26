import type * as THREE from 'three';
import type { ElementRange } from './solids.ts';

/**
 * Teste exato da seleção por caixa na 3D: os triângulos de uma peça projetados e recortados no plano próximo, contra o
 * retângulo em NDC. Só roda para os elementos cuja caixa envolvente fica na borda do retângulo.
 */

/** Uma parte de um elemento: geometria indexada, matriz para o mundo e os intervalos do índice que são dele. */
export interface PecaDeElemento {
  geometria: THREE.BufferGeometry;
  matriz: ArrayLike<number>;
  faixas: readonly ElementRange[];
}

interface Retangulo {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Vértices do triângulo em coordenadas de recorte (x, y, z, w) e o polígono já recortado, em NDC. Sem alocar por triângulo. */
const clip = new Float64Array(12);
const poli = new Float64Array(10);
const mvp = new Float64Array(16);

function multiplicar(a: ArrayLike<number>, b: ArrayLike<number>): void {
  for (let c = 0; c < 4; c++) {
    for (let l = 0; l < 4; l++) {
      mvp[4 * c + l] = a[l]! * b[4 * c]! + a[4 + l]! * b[4 * c + 1]! + a[8 + l]! * b[4 * c + 2]! + a[12 + l]! * b[4 * c + 3]!;
    }
  }
}

/** Recorta o triângulo de `clip` no plano próximo (z ≥ −w); devolve o número de vértices de `poli`. */
function recortar(): number {
  let n = 0;
  for (let i = 0; i < 3; i++) {
    const a = 4 * i;
    const b = 4 * ((i + 1) % 3);
    const da = clip[a + 2]! + clip[a + 3]!;
    const db = clip[b + 2]! + clip[b + 3]!;
    if (da >= 0) {
      const w = clip[a + 3]!;
      poli[2 * n] = clip[a]! / w;
      poli[2 * n + 1] = clip[a + 1]! / w;
      n++;
    }
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      const w = clip[a + 3]! + (clip[b + 3]! - clip[a + 3]!) * t;
      poli[2 * n] = (clip[a]! + (clip[b]! - clip[a]!) * t) / w;
      poli[2 * n + 1] = (clip[a + 1]! + (clip[b + 1]! - clip[a + 1]!) * t) / w;
      n++;
    }
  }
  return n;
}

/** O polígono convexo de `poli` (n vértices) toca o retângulo? Eixos separadores: os do retângulo e as normais das arestas. */
function poligonoToca(n: number, r: Retangulo): boolean {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = poli[2 * i]!;
    const y = poli[2 * i + 1]!;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < r.x0 || x0 > r.x1 || y1 < r.y0 || y0 > r.y1) return false;
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  const mx = (r.x1 - r.x0) / 2;
  const my = (r.y1 - r.y0) / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const nx = poli[2 * i + 1]! - poli[2 * j + 1]!;
    const ny = poli[2 * j]! - poli[2 * i]!;
    let min = Infinity;
    let max = -Infinity;
    for (let k = 0; k < n; k++) {
      const d = nx * poli[2 * k]! + ny * poli[2 * k + 1]!;
      if (d < min) min = d;
      if (d > max) max = d;
    }
    const centro = nx * cx + ny * cy;
    const meia = Math.abs(nx) * mx + Math.abs(ny) * my;
    if (max < centro - meia || min > centro + meia) return false;
  }
  return true;
}

/**
 * Janela: TODOS os vértices da peça à frente do plano próximo e dentro do retângulo. Cruzamento: ALGUM triângulo, recortado
 * no plano próximo, toca o retângulo. `pv` é projeção × vista (16 números, coluna a coluna).
 */
export function pecaPassa(peca: PecaDeElemento, pv: ArrayLike<number>, r: Retangulo, modo: 'janela' | 'cruzamento'): boolean {
  const g = peca.geometria;
  const index = g.index!.array;
  const pos = g.getAttribute('position') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  const intercalado = (pos as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute === true;
  const array = pos.array as ArrayLike<number>;
  const passo = intercalado ? (pos as THREE.InterleavedBufferAttribute).data.stride : pos.itemSize;
  const desloc = intercalado ? (pos as THREE.InterleavedBufferAttribute).offset : 0;
  multiplicar(pv, peca.matriz);
  for (const faixa of peca.faixas) {
    const fim = Math.min(faixa.start + faixa.count, index.length) - 2;
    for (let k = faixa.start; k < fim; k += 3) {
      let atras = 0;
      for (let v = 0; v < 3; v++) {
        const o = index[k + v]! * passo + desloc;
        const x = array[o]!;
        const y = array[o + 1]!;
        const z = array[o + 2]!;
        for (let l = 0; l < 4; l++) clip[4 * v + l] = mvp[l]! * x + mvp[4 + l]! * y + mvp[8 + l]! * z + mvp[12 + l]!;
        if (clip[4 * v + 2]! + clip[4 * v + 3]! < 0) atras++;
      }
      if (modo === 'janela') {
        if (atras) return false;
        for (let v = 0; v < 3; v++) {
          const w = clip[4 * v + 3]!;
          const x = clip[4 * v]! / w;
          const y = clip[4 * v + 1]! / w;
          if (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) return false;
        }
      } else if (atras < 3 && poligonoToca(recortar(), r)) return true;
    }
  }
  return modo === 'janela';
}
