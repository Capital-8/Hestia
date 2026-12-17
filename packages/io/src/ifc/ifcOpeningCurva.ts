/**
 * Esquadria no IFC em parede em arco e/ou inclinada (0.3.0): o vazio e as peças saem como sólidos facetados com a MESMA lei do
 * 3D, no sistema local do vão (t ao longo da tangente no centro, s na normal, z a partir do peitoril):
 *  1. inclinação: o referencial do motor (`refDaEsquadriaInclinada`: plano inclinado gira −θ e desloca; plano vertical ancora
 *     o caixilho em prumo); o furo usa `pontoDoFuroInclinado` (perpendicular às faces ou cisalhado);
 *  2. arco: a peça é varrida ao longo do arco (`curvarPontoNoVao`), com cordas de flecha ≤ 0,3 mm.
 */
import { aplicarRefInclinado, cordaMaximaCurva, curvarPontoNoVao, pontoDoFuroInclinado, refDaEsquadriaInclinada, type CurvaDoVao, type RefInclinado } from '@hestia/engine';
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

/** Inclinação da parede e plano da esquadria (o do vão: `inclinado` só quando o furo inclinado cabe no arco). */
export interface InclinacaoDoVao {
  tilt: number;
  plano: 'inclinado' | 'vertical';
  /** Peitoril do vão em relação à base da parede (m). */
  sill: number;
}

/** Ponto local do vão, já com a inclinação e o arco, em coordenadas do placement (z a partir da cota da origem). */
export type MapaDoVao = (t: number, s: number, z: number) => [number, number, number];

/** Referencial do caixilho (peças): referencial do motor, depois o arco. */
export function mapaDasPecas(curva: CurvaDoVao | undefined, inc: InclinacaoDoVao | undefined, espessura: number, caixas: readonly CaixaLocal[]): MapaDoVao {
  const ref: RefInclinado | null = inc ? refDaEsquadriaInclinada(inc.tilt, inc.plano, inc.sill, espessura, caixas) : null;
  return (t, s, z) => {
    const [x, y, zz] = ref ? aplicarRefInclinado(ref, t, s, z) : [t, s, z];
    return curva ? curvarPontoNoVao(curva, x, y, zz) : [x, y, zz];
  };
}

/** Referencial do furo (vazio): perpendicular às faces ou cisalhado pelo mapa da parede, depois o arco. */
export function mapaDoFuro(curva: CurvaDoVao | undefined, inc: InclinacaoDoVao | undefined): MapaDoVao {
  return (t, s, z) => {
    const [x, y, zz] = inc ? pontoDoFuroInclinado(inc.tilt, inc.plano, inc.sill, t, s, z) : [t, s, z];
    return curva ? curvarPontoNoVao(curva, x, y, zz) : [x, y, zz];
  };
}

/**
 * Caixa do vão levada pelo mapa: IFCFACETEDBREP fechado. Com arco a caixa é subdividida ao longo de t. `origemZ`: cota (a partir
 * do peitoril) da origem do placement do sólido; 0 quando ele nasce no peitoril.
 */
export function caixaBrep(w: StepWriter, mapa: MapaDoVao, b: CaixaLocal, curva: CurvaDoVao | undefined, origemZ = 0): number {
  const n = curva ? Math.max(1, Math.ceil((b.t1 - b.t0) / cordaMaximaCurva(curva.radius))) : 1;
  const P = (i: number, s: number, z: number): P3 => {
    const t = b.t0 + ((b.t1 - b.t0) * i) / n;
    const [x, y, zz] = mapa(t, s, z);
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
