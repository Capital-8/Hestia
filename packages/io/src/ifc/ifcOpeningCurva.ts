/**
 * Esquadria curva no IFC (0.3.0): em parede em arco (só curva ou curva e inclinada) a peça e o vazio do vão saem como sólidos
 * facetados varridos ao longo do arco, com a mesma lei do 3D (`curvarPontoNoVao`), no sistema local do vão (t ao longo da
 * tangente no centro, s na normal, z a partir do peitoril). Em parede inclinada a normal ganha o deslocamento
 * `(peitoril + z)·tanθ` da superfície média (a esquadria do IFC é montada em prumo, sem o giro do plano inclinado).
 */
import { cordaMaximaCurva, curvarPontoNoVao, type CurvaDoVao } from '@hestia/engine';
import { brepDeTriangulos, type P3 } from './ifcSolids.ts';
import type { StepWriter } from './ifcStep.ts';

export interface CaixaLocal {
  t0: number;
  t1: number;
  s0: number;
  s1: number;
  z0: number;
  z1: number;
}

/** Caixa do vão varrida ao longo do arco: IFCFACETEDBREP fechado, com cordas de flecha ≤ 0,3 mm. */
/** `origemZ`: cota (a partir do peitoril) da origem do placement do sólido; 0 quando ele nasce no peitoril. */
export function caixaCurvaBrep(w: StepWriter, curva: CurvaDoVao, b: CaixaLocal, origemZ = 0): number {
  const n = Math.max(1, Math.ceil((b.t1 - b.t0) / cordaMaximaCurva(curva.radius)));
  const P = (i: number, s: number, z: number): P3 => {
    const t = b.t0 + ((b.t1 - b.t0) * i) / n;
    const [x, y, zz] = curvarPontoNoVao(curva, t, s + (curva.sill + z) * curva.tn, z);
    return { x, y, z: zz - origemZ };
  };
  const tris: Array<[P3, P3, P3]> = [];
  const quad = (a: P3, c: P3, d: P3, e: P3): void => {
    tris.push([a, c, d], [a, d, e]);
  };
  for (let i = 0; i < n; i++) {
    // Normais para fora: base (-z), topo (+z), face s0 (-s) e face s1 (+s).
    quad(P(i, b.s0, b.z0), P(i, b.s1, b.z0), P(i + 1, b.s1, b.z0), P(i + 1, b.s0, b.z0));
    quad(P(i, b.s0, b.z1), P(i + 1, b.s0, b.z1), P(i + 1, b.s1, b.z1), P(i, b.s1, b.z1));
    quad(P(i, b.s0, b.z0), P(i + 1, b.s0, b.z0), P(i + 1, b.s0, b.z1), P(i, b.s0, b.z1));
    quad(P(i, b.s1, b.z0), P(i, b.s1, b.z1), P(i + 1, b.s1, b.z1), P(i + 1, b.s1, b.z0));
  }
  // Tampas nas pontas (t0: normal -t; t1: normal +t).
  quad(P(0, b.s0, b.z0), P(0, b.s0, b.z1), P(0, b.s1, b.z1), P(0, b.s1, b.z0));
  quad(P(n, b.s0, b.z0), P(n, b.s1, b.z0), P(n, b.s1, b.z1), P(n, b.s0, b.z1));
  return brepDeTriangulos(w, tris);
}
