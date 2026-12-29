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
 * Caixa do vão levada pelo mapa: malha fechada triangulada. Com arco a caixa é subdividida ao longo de t. `origemZ`: cota (a partir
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

/** Seção de uma peça ou vazio com contorno livre (vão com forma): `pts` no plano `plane` e a faixa `e0..e1` do eixo da extrusão. */
export interface PerfilLocal {
  plane: 'ts' | 'sz' | 'tz';
  pts: ReadonlyArray<readonly [number, number]>;
  e0: number;
  e1: number;
}

/**
 * Sólido de contorno livre levado pelo mapa (inclinação e arco): malha fechada triangulada. As arestas do contorno e a extrusão
 * ao longo de t são subdivididas até a corda de flecha ≤ 0,3 mm (o mesmo critério do 3D); as tampas são triangulações do
 * contorno subdividido. A orientação sai para fora (o sinal do volume corrige a paridade do plano).
 */
export function perfilBrep(w: StepWriter, mapa: MapaDoVao, perfil: PerfilLocal, curva: CurvaDoVao | undefined, origemZ = 0): number {
  const lim = curva ? cordaMaximaCurva(curva.radius) : Infinity;
  const local = (p: number, q: number, e: number): [number, number, number] => (perfil.plane === 'tz' ? [p, e, q] : perfil.plane === 'sz' ? [e, p, q] : [p, q, e]);
  const P = (p: number, q: number, e: number): P3 => {
    const [t, s, z] = local(p, q, e);
    const [x, y, zz] = mapa(t, s, z);
    return { x, y, z: zz - origemZ };
  };
  // Contorno anti-horário no plano (p, q), com as arestas subdivididas ao longo de t.
  let pts = perfil.pts.map(([p, q]) => [p, q] as [number, number]);
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i]!, b = pts[(i + 1) % pts.length]!; area2 += a[0] * b[1] - b[0] * a[1]; }
  if (area2 < 0) pts = pts.reverse();
  const tIdx = perfil.plane === 'sz' ? -1 : 0;
  const anel: Array<[number, number]> = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    const n = tIdx === 0 && Number.isFinite(lim) ? Math.max(1, Math.ceil(Math.abs(b[0] - a[0]) / lim)) : 1;
    for (let k = 0; k < n; k++) anel.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  // Fatias da extrusão: subdivide ao longo de t quando t é o eixo da extrusão.
  const ne = perfil.plane === 'sz' && Number.isFinite(lim) ? Math.max(1, Math.ceil((perfil.e1 - perfil.e0) / lim)) : 1;
  const E = (j: number): number => perfil.e0 + ((perfil.e1 - perfil.e0) * j) / ne;
  const tris: Array<[P3, P3, P3]> = [];
  const quad = (a: P3, b: P3, c: P3, d: P3): void => { tris.push([a, b, c], [a, c, d]); };
  for (let i = 0; i < anel.length; i++) {
    const a = anel[i]!, b = anel[(i + 1) % anel.length]!;
    for (let j = 0; j < ne; j++) quad(P(a[0], a[1], E(j)), P(b[0], b[1], E(j)), P(b[0], b[1], E(j + 1)), P(a[0], a[1], E(j + 1)));
  }
  for (const [a, u, v] of orelhas(anel)) {
    tris.push([P(a[0], a[1], perfil.e1), P(u[0], u[1], perfil.e1), P(v[0], v[1], perfil.e1)]);
    tris.push([P(a[0], a[1], perfil.e0), P(v[0], v[1], perfil.e0), P(u[0], u[1], perfil.e0)]);
  }
  // Orientação para fora: o volume (divergência) tem de ser positivo.
  let vol = 0;
  for (const [a, b, c] of tris) vol += (a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x)) / 6;
  return brepDeTriangulos(w, vol >= 0 ? tris : tris.map(([a, b, c]) => [a, c, b] as [P3, P3, P3]));
}

/** Triangulação por orelhas de um anel simples anti-horário (poucas centenas de vértices: O(n²) basta). */
function orelhas(anel: ReadonlyArray<readonly [number, number]>): Array<[[number, number], [number, number], [number, number]]> {
  const idx = anel.map((_, i) => i);
  const cruz = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const dentro = (p: readonly [number, number], a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]): boolean => cruz(a, b, p) >= -1e-12 && cruz(b, c, p) >= -1e-12 && cruz(c, a, p) >= -1e-12;
  const out: Array<[[number, number], [number, number], [number, number]]> = [];
  let guarda = 0;
  while (idx.length > 3 && guarda++ < 100000) {
    let cortou = false;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length]!, ib = idx[k]!, ic = idx[(k + 1) % idx.length]!;
      const a = anel[ia]!, b = anel[ib]!, c = anel[ic]!;
      if (cruz(a, b, c) <= 1e-14) continue;
      if (idx.some((m) => m !== ia && m !== ib && m !== ic && dentro(anel[m]!, a, b, c))) continue;
      out.push([[a[0], a[1]], [b[0], b[1]], [c[0], c[1]]]);
      idx.splice(k, 1);
      cortou = true;
      break;
    }
    if (!cortou) idx.splice(0, 1); // vértice colinear/degenerado: descarta e segue
  }
  if (idx.length === 3) { const [a, b, c] = [anel[idx[0]!]!, anel[idx[1]!]!, anel[idx[2]!]!]; if (cruz(a, b, c) > 1e-14) out.push([[a[0], a[1]], [b[0], b[1]], [c[0], c[1]]]); }
  return out;
}
