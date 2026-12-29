import * as THREE from 'three';
import { planosDaCaixaCorte, type CaixaCorte, type PlanoDaCaixa } from '@hestia/model';
import type { VetoresParte } from '../model3d/exportarVetores3d.ts';
import type { GrupoCortado } from './corpos.ts';
import { recortarSegmento } from './secao.ts';

/**
 * A caixa de corte no desenho vetorial da prancha e do PDF: triângulos e arestas do modelo recortados pelos seis planos,
 * mais as faces cortadas (que escondem o que está atrás) com o contorno e a hachura como arestas.
 */

type V3 = [number, number, number];

function recortarTriangulo(pol: V3[], planos: readonly PlanoDaCaixa[]): V3[] {
  let atual = pol;
  for (const p of planos) {
    const d = atual.map((v) => p.nx * v[0] + p.ny * v[1] + p.nz * v[2] + p.c);
    if (d.every((x) => x >= 0)) continue;
    const prox: V3[] = [];
    for (let i = 0; i < atual.length; i++) {
      const j = (i + 1) % atual.length;
      const a = atual[i]!;
      const b = atual[j]!;
      if (d[i]! >= 0) prox.push(a);
      if (d[i]! >= 0 !== d[j]! >= 0) {
        const s = d[i]! / (d[i]! - d[j]!);
        prox.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s]);
      }
    }
    atual = prox;
    if (atual.length === 0) break;
  }
  return atual;
}

/** Vetores do modelo cortados pela caixa (três vértices por triângulo, como os de entrada). */
export function cortarVetores(v: VetoresParte, caixa: CaixaCorte, faces: readonly GrupoCortado[]): VetoresParte {
  const planos = planosDaCaixaCorte(caixa, 0.0005);
  const tri: number[] = [];
  const arestas: number[] = [];
  const P = v.trianglePositions;
  const vert = (i: number): V3 => {
    const s = v.triangleIndices[i]! * 3;
    return [P[s]!, P[s + 1]!, P[s + 2]!];
  };
  for (let i = 0; i + 2 < v.triangleIndices.length; i += 3) {
    const pol = recortarTriangulo([vert(i), vert(i + 1), vert(i + 2)], planos);
    for (let k = 1; k + 1 < pol.length; k++) tri.push(...pol[0]!, ...pol[k]!, ...pol[k + 1]!);
  }
  const E = v.edges;
  for (let i = 0; i + 5 < E.length; i += 6) {
    const t = recortarSegmento([E[i]!, E[i + 1]!, E[i + 2]!], [E[i + 3]!, E[i + 4]!, E[i + 5]!], planos);
    if (t) arestas.push(...t[0], ...t[1]);
  }
  for (const g of faces) {
    for (const x of g.tri) tri.push(x);
    for (const x of g.contorno) arestas.push(x);
    for (const x of g.hachura) arestas.push(x);
  }
  const trianglePositions = Float32Array.from(tri);
  const box = new THREE.Box3();
  const q = new THREE.Vector3();
  for (let i = 0; i + 2 < tri.length; i += 3) box.expandByPoint(q.set(tri[i]!, tri[i + 1]!, tri[i + 2]!));
  for (let i = 0; i + 2 < arestas.length; i += 3) box.expandByPoint(q.set(arestas[i]!, arestas[i + 1]!, arestas[i + 2]!));
  return {
    trianglePositions,
    triangleIndices: Uint32Array.from({ length: tri.length / 3 }, (_, i) => i),
    edges: Float32Array.from(arestas),
    box,
    boxEdificacao: box.clone(),
  };
}

/** Eixos das redes (isométrico) recortados pela caixa. */
export function cortarEixos<T extends { a: V3; b: V3 }>(eixos: readonly T[], caixa: CaixaCorte): T[] {
  const planos = planosDaCaixaCorte(caixa, 0.0005);
  const out: T[] = [];
  for (const e of eixos) {
    const t = recortarSegmento(e.a, e.b, planos);
    if (t) out.push({ ...e, a: t[0], b: t[1] });
  }
  return out;
}

