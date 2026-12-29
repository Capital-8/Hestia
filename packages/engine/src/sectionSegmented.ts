import { dist, type MultiPolygon, type Polygon, type Ring, type Vec2 } from '@hestia/geom';
import type { SectionBeyond, SectionLevelPart, SectionOpening } from './section.ts';
import type { SectionLine } from './sectionGeom.ts';
import type { SectionMembrane } from './sectionMembrane.ts';
import type { RoofEdgeCandidate } from './sectionRoofs.ts';
import type { SectionSnapRing } from './sectionSnapRings.ts';

/** Um trecho reto do caminho de corte, com o deslocamento dele no eixo acumulado da vista. */
export interface SegmentoDoCorte {
  line: SectionLine;
  offset: number;
  length: number;
}

/** Caminho da linha: início, vértices intermediários e fim. */
export function pontosDaLinhaDeCorte(line: SectionLine): Vec2[] {
  return [{ ...line.a }, ...(line.vertices ?? []).map((v) => ({ ...v })), { ...line.b }];
}

/** Comprimento total do caminho de corte (soma dos trechos). */
export function comprimentoDaLinhaDeCorte(line: SectionLine): number {
  const pts = pontosDaLinhaDeCorte(line);
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1]!, pts[i]!);
  return total;
}

/** Trechos retos do caminho, cada um com seu plano (a, b) e o offset do eixo x da vista. */
export function segmentosDoCorte(line: SectionLine): SegmentoDoCorte[] {
  const pts = pontosDaLinhaDeCorte(line);
  const out: SegmentoDoCorte[] = [];
  let offset = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!;
    const length = dist(a, b);
    if (length < 1e-9) continue;
    out.push({ line: { a: { ...a }, b: { ...b }, depth: line.depth }, offset, length });
    offset += length;
  }
  if (out.length === 0) out.push({ line: { a: { ...line.a }, b: { ...line.b }, depth: line.depth }, offset: 0, length: 0 });
  return out;
}

export function parteDeCorteVazia(): SectionLevelPart {
  return { cuts: [], beyond: [], openings: [], membranes: [], snapRings: [], roofEdges: [], zMin: Infinity, zMax: -Infinity };
}

const movePoint = (p: Vec2, dx: number): Vec2 => ({ x: p.x + dx, y: p.y });
const moveRing = (ring: Ring, dx: number): Ring => ring.map((p) => movePoint(p, dx));
const movePolygon = (poly: Polygon, dx: number): Polygon => poly.map((ring) => moveRing(ring, dx));
const moveMulti = (m: MultiPolygon, dx: number): MultiPolygon => m.map((poly) => poly.map((ring) => moveRing(ring, dx)));

function moveOpenings(list: SectionOpening[], dx: number): SectionOpening[] {
  return list.map((o) => ({
    ...o,
    t0: o.t0 + dx,
    t1: o.t1 + dx,
    polygons: moveMulti(o.polygons, dx),
    ...(o.contorno
      ? {
          contorno: {
            aneis: o.contorno.aneis.map((ring) =>
              ring.map((s) => ({ ...s, a: movePoint(s.a, dx), b: movePoint(s.b, dx) })),
            ),
          },
        }
      : {}),
  }));
}

function moveBeyond(b: SectionBeyond, dx: number): SectionBeyond {
  return {
    ...b,
    polygons: moveMulti(b.polygons, dx),
    ...(b.depthPlane ? { depthPlane: { ...b.depthPlane, c: b.depthPlane.c - b.depthPlane.a * dx } } : {}),
  };
}

function moveMembranes(list: SectionMembrane[], dx: number): SectionMembrane[] {
  return list.map((m) => ({ ...m, pts: [movePoint(m.pts[0], dx), movePoint(m.pts[1], dx)] as [Vec2, Vec2] }));
}

function moveSnapRings(list: SectionSnapRing[], dx: number): SectionSnapRing[] {
  return list.map((s) => ({ ...s, ring: moveRing(s.ring, dx) }));
}

function moveRoofEdges(list: RoofEdgeCandidate[], dx: number): RoofEdgeCandidate[] {
  return list.map((e) => ({ ...e, a: movePoint(e.a, dx), b: movePoint(e.b, dx) }));
}

/** Soma ao acumulado `dst` uma parte de corte local deslocada por `dx` no eixo t da vista. */
export function anexarParteDeslocada(dst: SectionLevelPart, src: SectionLevelPart, dx: number): void {
  for (const c of src.cuts) dst.cuts.push({ ...c, polygon: movePolygon(c.polygon, dx) });
  for (const b of src.beyond) dst.beyond.push(moveBeyond(b, dx));
  dst.openings.push(...moveOpenings(src.openings, dx));
  dst.membranes.push(...moveMembranes(src.membranes, dx));
  dst.snapRings.push(...moveSnapRings(src.snapRings, dx));
  if (src.roofEdges) dst.roofEdges!.push(...moveRoofEdges(src.roofEdges, dx));
  dst.zMin = Math.min(dst.zMin, src.zMin);
  dst.zMax = Math.max(dst.zMax, src.zMax);
}

/**
 * Consulta um serviço que só recebe uma reta de corte (origem, direção e profundidade), trecho a trecho da linha
 * segmentada, deslocando cada resposta para o eixo `s` acumulado da vista. Linha reta: uma consulta só, com o mesmo
 * objeto que o serviço devolve (cache e identidade preservados).
 */
export function emSegmentosDoCorte<T>(
  line: SectionLine,
  consultar: (seg: SectionLine) => readonly T[] | null,
  deslocar: (item: T, offset: number) => T,
  recortar?: (item: T, comprimento: number) => readonly T[],
): T[] | null {
  const segmentos = segmentosDoCorte(line);
  if (segmentos.length === 1 && segmentos[0]!.offset === 0) return consultar(segmentos[0]!.line) as T[] | null;
  const out: T[] = [];
  for (const seg of segmentos) {
    const r = consultar(seg.line);
    if (r === null) return null;
    for (const item of r) {
      const partes = recortar ? recortar(item as T, seg.length) : [item as T];
      for (const parte of partes) out.push(seg.offset === 0 ? parte : deslocar(parte, seg.offset));
    }
  }
  return out;
}

/** Recorta uma polilinha à faixa vertical `minX..maxX` (eixo `s` da vista). Trechos fora somem; a linha inteira dentro fica igual. */
export function recortarPolilinhaX(
  pts: ReadonlyArray<{ x: number; y: number }>,
  closed: boolean,
  minX: number,
  maxX: number,
): Array<{ pts: Array<{ x: number; y: number }>; closed: boolean }> {
  if (pts.length < 2) return [];
  const eps = 1e-9;
  let dentroTudo = true;
  for (const q of pts) if (q.x < minX - eps || q.x > maxX + eps) { dentroTudo = false; break; }
  if (dentroTudo) return [{ pts: pts.map((q) => ({ x: q.x, y: q.y })), closed }];
  const segs: Array<[{ x: number; y: number }, { x: number; y: number }]> = [];
  for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i]!, pts[i + 1]!]);
  if (closed && pts.length >= 3) segs.push([pts[pts.length - 1]!, pts[0]!]);
  const out: Array<{ pts: Array<{ x: number; y: number }>; closed: boolean }> = [];
  let atual: Array<{ x: number; y: number }> | null = null;
  const fechar = (): void => {
    if (atual && atual.length >= 2) out.push({ pts: atual, closed: false });
    atual = null;
  };
  for (const [a, b] of segs) {
    const dx = b.x - a.x;
    let t0 = 0, t1 = 1;
    if (Math.abs(dx) < 1e-15) {
      if (a.x < minX - eps || a.x > maxX + eps) { fechar(); continue; }
    } else {
      const ta = (minX - a.x) / dx, tb = (maxX - a.x) / dx;
      const lo = Math.min(ta, tb), hi = Math.max(ta, tb);
      t0 = Math.max(t0, lo);
      t1 = Math.min(t1, hi);
      if (t0 >= t1 - 1e-12) { fechar(); continue; }
    }
    const dy = b.y - a.y;
    const p0 = { x: a.x + dx * t0, y: a.y + dy * t0 };
    const p1 = { x: a.x + dx * t1, y: a.y + dy * t1 };
    if (!atual) atual = [p0, p1];
    else {
      const ult = atual[atual.length - 1]!;
      if (Math.abs(ult.x - p0.x) < 1e-9 && Math.abs(ult.y - p0.y) < 1e-9) atual.push(p1);
      else { fechar(); atual = [p0, p1]; }
    }
    if (t1 < 1 - 1e-12) fechar();
  }
  fechar();
  return out;
}
