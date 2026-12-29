import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { arestasDeParede, arestasPorAngulo } from './arestasRapidas3d.ts';

function viaThree(pos: number[], idx: number[] | null, ang: number): number[] {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (idx) g.setIndex(idx);
  const e = new THREE.EdgesGeometry(g, ang);
  return Array.from(e.getAttribute('position').array);
}

/** Gerador pseudoaleatório determinístico. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function cubo(cx: number, cy: number, cz: number, l: number): { pos: number[]; idx: number[] } {
  const v: number[][] = [];
  for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) v.push([cx + x * l, cy + y * l, cz + z * l]);
  const f = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
  const idx: number[] = [];
  for (const q of f) idx.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!);
  return { pos: v.flat(), idx };
}

describe('arestasPorAngulo: igual ao THREE.EdgesGeometry', () => {
  it('cubo indexado e vários cubos juntos', () => {
    const c = cubo(0, 0, 0, 1);
    expect(arestasPorAngulo(c.pos, c.idx, 28)).toEqual(viaThree(c.pos, c.idx, 28));
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < 20; i++) {
      const k = cubo(i * 1.5, (i % 3) * 0.7, 0.123 * i, 0.5 + (i % 4) * 0.1);
      idx.push(...k.idx.map((x) => x + pos.length / 3));
      pos.push(...k.pos);
    }
    expect(arestasPorAngulo(pos, idx, 28)).toEqual(viaThree(pos, idx, 28));
  });

  it('malha sem índices (3 vértices por triângulo) com faces coplanares, degeneradas e duplicadas', () => {
    const r = rng(7);
    const pos: number[] = [];
    for (let i = 0; i < 300; i++) {
      const a = [Math.round(r() * 6) / 2, Math.round(r() * 6) / 2, Math.round(r() * 2) / 2];
      const b = [Math.round(r() * 6) / 2, Math.round(r() * 6) / 2, Math.round(r() * 2) / 2];
      const c = [Math.round(r() * 6) / 2, Math.round(r() * 6) / 2, Math.round(r() * 2) / 2];
      pos.push(...a, ...b, ...c);
    }
    for (const ang of [1, 10, 28, 60, 89]) expect(arestasPorAngulo(pos, null, ang)).toEqual(viaThree(pos, null, ang));
  });

  it('coordenadas fracionárias e negativas, vértices a menos de 1e-4 (mesmo hash)', () => {
    const r = rng(11);
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < 200; i++) {
      pos.push((r() - 0.5) * 40, (r() - 0.5) * 40, r() * 9);
      if (i % 3 === 0 && i > 0) pos.push(pos[pos.length - 3]! + 3e-5, pos[pos.length - 2]!, pos[pos.length - 1]!);
    }
    const n = pos.length / 3;
    for (let t = 0; t < 400; t++) idx.push(Math.floor(r() * n), Math.floor(r() * n), Math.floor(r() * n));
    expect(arestasPorAngulo(pos, idx, 28)).toEqual(viaThree(pos, idx, 28));
  });
});

describe('arestasPorAngulo: malha soldada pequena igual à implementação anterior (ordem inclusive)', () => {
  it('cubos com vértices compartilhados, degenerados e duplicados dão as mesmas arestas que o three', () => {
    const r = rng(23);
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < 40; i++) {
      const k = cubo(Math.round(r() * 8) / 2, Math.round(r() * 8) / 2, 0, 0.5);
      idx.push(...k.idx.map((x) => x + pos.length / 3));
      pos.push(...k.pos);
    }
    idx.push(0, 0, 1, 2, 2, 2);
    for (const ang of [5, 28, 80]) expect(arestasPorAngulo(pos, idx, ang)).toEqual(viaThree(pos, idx, ang));
  });
});

describe('arestasDeParede: arestas vincadas sem alocacao por triangulo', () => {
  it('suporta folha simples, faces sobrepostas em sentidos opostos e aresta com 3+ triangulos', () => {
    const c = cubo(0, 0, 0, 1);
    // Cubo fechado: exatamente 12 arestas de 90 graus (72 floats).
    const eCubo = arestasDeParede(c.pos, c.idx, 28);
    expect(eCubo).toHaveLength(12 * 6);

    // Duas faces coplanares em sentidos opostos compartilhando aresta interna nao criam vinco falso.
    const posCopl = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0];
    const idxOpostos = [0, 1, 2, 0, 3, 2]; // normal +Z e -Z na diagonal (0,2)
    const eOpostos = arestasDeParede(posCopl, idxOpostos, 28);
    // 4 arestas de borda aberta (cada uma com 1 triangulo); a diagonal (0,2) tem dot=-1 => |dot|=1 > cos(28).
    expect(eOpostos).toHaveLength(4 * 6);

    // Aresta (0,1) compartilhada por 3 triangulos (2 coplanares + 1 perpendicular): sai exatamente uma vez.
    const pos3 = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1];
    const idx3 = [0, 1, 2, 1, 0, 3, 0, 1, 4];
    const e3 = arestasDeParede(pos3, idx3, 28);
    let cont01 = 0;
    for (let i = 0; i < e3.length; i += 6) {
      const a = [e3[i], e3[i + 1], e3[i + 2]];
      const b = [e3[i + 3], e3[i + 4], e3[i + 5]];
      const eh01 =
        (a[0] === 0 && a[1] === 0 && a[2] === 0 && b[0] === 1 && b[1] === 0 && b[2] === 0)
        || (b[0] === 0 && b[1] === 0 && b[2] === 0 && a[0] === 1 && a[1] === 0 && a[2] === 0);
      if (eh01) cont01 += 1;
    }
    expect(cont01).toBe(1);

    // Triangulo degenerado e ignorado sem falhar.
    expect(arestasDeParede([0, 0, 0, 0, 0, 0, 1, 0, 0], [0, 1, 2], 28)).toEqual([]);
  });
});
