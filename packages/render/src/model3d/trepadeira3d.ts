import * as THREE from 'three';
import type { Trepada } from '@hestia/engine';
import { uvDaCelula, type FolhaDaEspecie } from '../vegetacao/trepadeiraFolha.ts';
import { contornoDoCartao, malhaDosRamos } from '../vegetacao/trepadeiraMalha.ts';

/**
 * Geometrias da trepadeira para a vista 3D. As contas (matrizes das folhas e malha dos ramos) ficam guardadas pela
 * geração: mudar outra planta ou parede remonta os objetos sem recalcular a trepadeira.
 */

/** Cartão unitário (a medida vai na matriz de cada folha) com o recorte da variação `celula`. */
export function geometriaDoCartao(folha: FolhaDaEspecie, celula: number): THREE.BufferGeometry {
  const forma = contornoDoCartao(folha);
  const uv = uvDaCelula(folha, celula);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(forma.pontos.flatMap(([x, y]) => [x, y, 0]), 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(forma.pontos.flatMap(() => [0, 0, 1]), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(forma.pontos.flatMap(([x, y]) => [uv.u0 + (x + 0.5) * uv.lado, uv.v0 + (0.5 - y) * uv.lado]), 2));
  geo.setIndex([...forma.tris]);
  return geo;
}

const MATRIZES = new WeakMap<Trepada, Map<number, Float32Array>>();

/** Matrizes das folhas, por variação do recorte (colunas: largura, altura, normal, centro). */
export function matrizesDasFolhas(t: Trepada): Map<number, Float32Array> {
  let r = MATRIZES.get(t);
  if (r) return r;
  const listas = new Map<number, number[]>();
  const x = new THREE.Vector3();
  const y = new THREE.Vector3();
  const z = new THREE.Vector3();
  for (const f of t.folhas) {
    let l = listas.get(f.celula);
    if (!l) listas.set(f.celula, (l = []));
    x.fromArray(f.eixoX);
    y.fromArray(f.eixoY);
    z.crossVectors(x, y).normalize();
    l.push(x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, f.pos[0], f.pos[1], f.pos[2], 1);
  }
  r = new Map([...listas].sort((a, b) => a[0] - b[0]).map(([c, l]) => [c, new Float32Array(l)]));
  MATRIZES.set(t, r);
  return r;
}

const TONS = new WeakMap<Trepada, Map<number, Float32Array>>();

/**
 * Tom de cada folha (fator sobre o material da espécie, em cor linear): um pouco mais claro que a textura, variando
 * entre folhas do verde fechado ao levemente amarelado, sem saturar.
 */
export function tonsDasFolhas(t: Trepada): Map<number, Float32Array> {
  let r = TONS.get(t);
  if (r) return r;
  const listas = new Map<number, number[]>();
  for (const f of t.folhas) {
    let l = listas.get(f.celula);
    if (!l) listas.set(f.celula, (l = []));
    const claro = 1.12 + ((f.semente % 997) / 997) * 0.55;
    const amarelo = ((f.semente % 613) / 613) * 0.16;
    l.push(claro * (1 + amarelo), claro * (1 + amarelo * 0.45), claro * (1 - amarelo * 0.3));
  }
  r = new Map([...listas].map(([c, l]) => [c, new Float32Array(l)]));
  TONS.set(t, r);
  return r;
}

const RAMOS = new WeakMap<Trepada, { positions: Float32Array; normals: Float32Array; uvs: Float32Array; indices: Uint32Array; matriz: Float32Array }>();

export function ramosDaTrepada(t: Trepada): { geo: THREE.BufferGeometry; matriz: Float32Array } {
  let r = RAMOS.get(t);
  if (!r) {
    const origem = t.ramos[0]?.a ?? [0, 0, 0];
    const m = malhaDosRamos(t.ramos, t.folhas, origem);
    const matriz = new Float32Array(new THREE.Matrix4().makeTranslation(origem[0], origem[1], origem[2]).elements);
    r = { positions: m.positions, normals: m.normals, uvs: m.uvs, indices: m.indices, matriz };
    RAMOS.set(t, r);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(r.positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(r.normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(r.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(r.indices, 1));
  return { geo, matriz: r.matriz };
}
