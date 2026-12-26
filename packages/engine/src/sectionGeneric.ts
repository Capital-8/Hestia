import { union, type MultiPolygon, type Polygon } from '@hestia/geom';
import { type Generic, type Id, type Project } from '@hestia/model';
import type { SectionBeyond, SectionOrigin } from './section.ts';
import {
  chaveDaLinhaDeCorte,
  gravarCacheGenericoSecao,
  lerCacheGenericoSecao,
  obterIndiceSecaoDoNivel,
  registrarGenericoCache,
} from './sectionCacheElemento.ts';
import { EPS_T, rect, sectionFrame, type SectionLine } from './sectionGeom.ts';

/**
 * Corte e elevação dos objetos genéricos importados (`Generic`, malha triangular em coordenadas de mundo).
 *
 * O plano da vista é o mesmo dos demais elementos: (t, z) ao longo da linha de corte e cota, com `w` = distância ao
 * plano no sentido da normal à esquerda. Os triângulos estão todos no mundo (o genérico já guarda as posições finais),
 * então não há transformação de instância: basta projetar cada vértice em (t, z, w).
 *
 * - Cortado pelo plano (`w = 0`): interseção triângulo-plano em segmentos (t, z) e preenchimento por paridade nas linhas
 *   da grade; malha aberta pode dar linhas ímpares (vai do primeiro ao último cruzamento).
 * - Além do plano/elevação (`0 < w < profundidade`): silhueta da projeção em (t, z), rasterizada e unida em polígonos.
 * - Dono: `genericId` na origem (seleção, ocultar/isolar e categoria da classe de origem, como os demais importados).
 */
export interface GenericSection {
  cut: Array<{ materialId: Id; polygon: Polygon; origin: SectionOrigin }>;
  beyond: SectionBeyond[];
  zMin: number;
  zMax: number;
}

/** Células na maior dimensão da grade (resolução da silhueta e do corte). */
const GRADE = 160;
/** Célula mínima (m): abaixo disto não vale a pena refinar. */
const CELULA_MIN = 0.002;

interface PerGeneric {
  materialId: Id;
  cut: Polygon[];
  beyond: { polygons: MultiPolygon; depth: number } | null;
  zMin: number;
  zMax: number;
}

/** Material do genérico: o da cor do IFC quando existir (o mesmo id criado na importação); senão o concreto padrão. */
function materialIdOf(e: Generic): Id {
  if (!e.color) return 'mat_concreto';
  const hex = e.color.replace('#', '').toLowerCase();
  return e.opacity != null && e.opacity < 0.999 ? `im_${hex}_${String(Math.round(e.opacity * 100)).padStart(3, '0')}` : `im_${hex}`;
}

class Grade {
  readonly w: number;
  readonly h: number;
  readonly cells: Uint8Array;
  constructor(readonly t0: number, readonly z0: number, readonly cell: number, w: number, h: number) {
    this.w = w;
    this.h = h;
    this.cells = new Uint8Array(w * h);
  }
  span(row: number, a: number, b: number): void {
    if (row < 0 || row >= this.h) return;
    let i0 = Math.floor((Math.min(a, b) - this.t0) / this.cell);
    let i1 = Math.floor((Math.max(a, b) - this.t0) / this.cell);
    if (i1 < 0 || i0 >= this.w) return;
    i0 = Math.max(0, i0);
    i1 = Math.min(this.w - 1, i1);
    this.cells.fill(1, row * this.w + i0, row * this.w + i1 + 1);
  }
  toPolygons(): MultiPolygon {
    const rects: Polygon[] = [];
    let open = new Map<string, { i0: number; i1: number; r0: number }>();
    for (let r = 0; r <= this.h; r++) {
      const now = new Map<string, { i0: number; i1: number; r0: number }>();
      if (r < this.h) {
        let i = 0;
        while (i < this.w) {
          if (!this.cells[r * this.w + i]) { i++; continue; }
          const s = i;
          while (i < this.w && this.cells[r * this.w + i]) i++;
          const key = `${s}:${i}`;
          now.set(key, open.get(key) ?? { i0: s, i1: i, r0: r });
        }
      }
      for (const [k, v] of open) {
        if (!now.has(k)) rects.push([rect(this.t0 + v.i0 * this.cell, this.t0 + v.i1 * this.cell, this.z0 + v.r0 * this.cell, this.z0 + r * this.cell)]);
      }
      open = now;
    }
    return rects.length === 0 ? [] : union(...rects.map((p) => [p] as MultiPolygon));
  }
}

function compute(e: Generic, line: SectionLine): PerGeneric | null {
  const { length, d, n } = sectionFrame(line);
  const pos = e.mesh.positions;
  const idx = e.mesh.indices;
  const nv = Math.floor(pos.length / 3);
  if (nv === 0 || idx.length < 3) return null;
  const v = new Float64Array(nv * 3);
  let tLo = Infinity, tHi = -Infinity, wLo = Infinity, wHi = -Infinity, zLo = Infinity, zHi = -Infinity;
  for (let i = 0; i < nv; i++) {
    const x = pos[3 * i]!, y = pos[3 * i + 1]!, z = pos[3 * i + 2]!;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    const t = (x - line.a.x) * d.x + (y - line.a.y) * d.y;
    const w = (x - line.a.x) * n.x + (y - line.a.y) * n.y;
    v[3 * i] = t;
    v[3 * i + 1] = z;
    v[3 * i + 2] = w;
    tLo = Math.min(tLo, t); tHi = Math.max(tHi, t);
    zLo = Math.min(zLo, z); zHi = Math.max(zHi, z);
    wLo = Math.min(wLo, w); wHi = Math.max(wHi, w);
  }
  if (!Number.isFinite(tLo) || tHi < -1e-9 || tLo > length + 1e-9 || wHi < -1e-9 || wLo > line.depth + 1e-9) return null;

  const tri: number[] = []; // 9 números por triângulo: (t, z, w) x 3
  let wMin = Infinity;
  for (let k = 0; k + 2 < idx.length; k += 3) {
    const ia = idx[k]!, ib = idx[k + 1]!, ic = idx[k + 2]!;
    if (!(Number.isInteger(ia) && Number.isInteger(ib) && Number.isInteger(ic) && ia >= 0 && ib >= 0 && ic >= 0 && ia < nv && ib < nv && ic < nv)) continue;
    const a = ia * 3, b = ib * 3, c = ic * 3;
    const [w0, w1, w2] = [v[a + 2]!, v[b + 2]!, v[c + 2]!];
    if (![v[a]!, v[b]!, v[c]!, v[a + 1]!, v[b + 1]!, v[c + 1]!, w0, w1, w2].every(Number.isFinite)) continue;
    if (Math.max(w0, w1, w2) < 0 || Math.min(w0, w1, w2) > line.depth) continue;
    tri.push(v[a]!, v[a + 1]!, w0, v[b]!, v[b + 1]!, w1, v[c]!, v[c + 1]!, w2);
    wMin = Math.min(wMin, w0, w1, w2);
  }
  const nt = tri.length / 9;
  if (nt === 0) return null;

  let t0 = Infinity, t1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < tri.length; i += 3) {
    t0 = Math.min(t0, tri[i]!); t1 = Math.max(t1, tri[i]!);
    z0 = Math.min(z0, tri[i + 1]!); z1 = Math.max(z1, tri[i + 1]!);
  }
  t0 = Math.max(0, t0);
  t1 = Math.min(length, t1);
  if (t1 - t0 < EPS_T || z1 - z0 < 1e-6) return null;
  const cell = Math.max(CELULA_MIN, Math.max(t1 - t0, z1 - z0) / GRADE);
  const w = Math.max(1, Math.ceil((t1 - t0) / cell));
  const h = Math.max(1, Math.ceil((z1 - z0) / cell));

  const sil = new Grade(t0, z0, cell, w, h);
  const cutSegs: Array<[number, number, number, number]> = [];
  for (let i = 0; i < tri.length; i += 9) {
    const X = [tri[i]!, tri[i + 3]!, tri[i + 6]!], Z = [tri[i + 1]!, tri[i + 4]!, tri[i + 7]!], W = [tri[i + 2]!, tri[i + 5]!, tri[i + 8]!];
    const zlo = Math.min(Z[0]!, Z[1]!, Z[2]!), zhi = Math.max(Z[0]!, Z[1]!, Z[2]!);
    const r0 = Math.max(0, Math.floor((zlo - z0) / cell)), r1 = Math.min(h - 1, Math.floor((zhi - z0) / cell));
    for (let r = r0; r <= r1; r++) {
      const zc = Math.min(zhi, Math.max(zlo, z0 + (r + 0.5) * cell));
      let a = Infinity, b = -Infinity;
      for (let e = 0; e < 3; e++) {
        const j = (e + 1) % 3;
        const za = Z[e]!, zb = Z[j]!;
        if ((za - zc) * (zb - zc) > 0) continue;
        const x = za === zb ? undefined : X[e]! + ((X[j]! - X[e]!) * (zc - za)) / (zb - za);
        if (x === undefined) { a = Math.min(a, X[e]!, X[j]!); b = Math.max(b, X[e]!, X[j]!); } else { a = Math.min(a, x); b = Math.max(b, x); }
      }
      if (a <= b) sil.span(r, a, b);
    }
    if (Math.min(W[0]!, W[1]!, W[2]!) < 0 && Math.max(W[0]!, W[1]!, W[2]!) > 0) {
      const pts: Array<[number, number]> = [];
      for (let e = 0; e < 3; e++) {
        const j = (e + 1) % 3;
        const wa = W[e]!, wb = W[j]!;
        if ((wa < 0 && wb > 0) || (wa > 0 && wb < 0)) {
          const s = wa / (wa - wb);
          pts.push([X[e]! + (X[j]! - X[e]!) * s, Z[e]! + (Z[j]! - Z[e]!) * s]);
        }
      }
      if (pts.length === 2) cutSegs.push([pts[0]![0], pts[0]![1], pts[1]![0], pts[1]![1]]);
    }
  }
  const beyondPolys = sil.toPolygons();

  let cutPolys: Polygon[] = [];
  if (cutSegs.length > 0) {
    const cg = new Grade(t0, z0, cell, w, h);
    const cross: number[][] = Array.from({ length: h }, () => []);
    for (const [ta, za, tb, zb] of cutSegs) {
      if (za === zb) continue;
      const lo = Math.min(za, zb), hi = Math.max(za, zb);
      const r0 = Math.max(0, Math.ceil((lo - z0) / cell - 0.5)), r1 = Math.min(h - 1, Math.floor((hi - z0) / cell - 0.5));
      for (let r = r0; r <= r1; r++) {
        const zc = z0 + (r + 0.5) * cell;
        cross[r]!.push(ta + ((tb - ta) * (zc - za)) / (zb - za));
      }
    }
    for (let r = 0; r < h; r++) {
      const xs = cross[r]!.sort((a, b) => a - b);
      if (xs.length < 2) continue;
      if (xs.length % 2 === 0) for (let k = 0; k < xs.length; k += 2) cg.span(r, xs[k]!, xs[k + 1]!);
      else cg.span(r, xs[0]!, xs[xs.length - 1]!);
    }
    cutPolys = cg.toPolygons().filter((q) => q[0] && q[0].length >= 3);
  }
  return {
    materialId: materialIdOf(e),
    cut: cutPolys,
    beyond: beyondPolys.length ? { polygons: beyondPolys, depth: Math.max(0, wMin) } : null,
    zMin: z0,
    zMax: z1,
  };
}

/** Corte e projeção dos objetos genéricos de um nível na vista de corte ou elevação. */
export function sectionOfGeneric(p: Project, levelId: Id, line: SectionLine): GenericSection {
  const out: GenericSection = { cut: [], beyond: [], zMin: Infinity, zMax: -Infinity };
  const { length } = sectionFrame(line);
  if (length < 1e-6) return out;
  const key = chaveDaLinhaDeCorte(line);
  const list = obterIndiceSecaoDoNivel(p, levelId).generics;
  for (const g of list) {
    const hit = lerCacheGenericoSecao<PerGeneric | null>(g, key);
    let r: PerGeneric | null;
    if (hit.hit) {
      registrarGenericoCache(true);
      r = hit.value;
    } else {
      registrarGenericoCache(false);
      r = compute(g, line);
      gravarCacheGenericoSecao(g, key, r);
    }
    if (!r) continue;
    const origin: SectionOrigin = { genericId: g.id };
    for (const polygon of r.cut) out.cut.push({ materialId: r.materialId, polygon, origin });
    if (r.beyond) out.beyond.push({ genericId: g.id, materialId: r.materialId, layerIndex: 0, depth: r.beyond.depth, polygons: r.beyond.polygons });
    out.zMin = Math.min(out.zMin, r.zMin);
    out.zMax = Math.max(out.zMax, r.zMax);
  }
  return out;
}
