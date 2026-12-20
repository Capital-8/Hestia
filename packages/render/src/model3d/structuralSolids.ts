import { arcPointAt, arcTangentAt, type Vec2 } from '@hestia/geom';
import {
  beamArc,
  beamElevationSpan,
  beamProfileRingSZ,
  beamsOnLevel,
  categoriaDoElemento,
  columnPolygon,
  findBeamType,
  findColumnType,
  findFootingType,
  findPileType,
  footingCenteredRectWorld,
  footingElevationSpan,
  footingPileWorld,
  footingPolygon,
  footingShapeDims,
  footingsOnLevel,
  pileElevationSpan,
  pilesOnLevel,
  type Footing,
  type FootingType,
  type Beam,
  type BeamType,
  type GraphicsCategory,
  type Id,
  type Project,
} from '@hestia/model';
import { resolveColumnsOnLevel } from '@hestia/engine';
import { emitFace, extrudePolygon, ofElement, push, type SolidBatch } from './solids.ts';

function emitBeamSegment(
  b: SolidBatch,
  ring: readonly Vec2[],
  p0: Vec2,
  n0: Vec2,
  p1: Vec2,
  n1: Vec2,
  nMid: Vec2,
): void {
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const ds = q.x - p.x;
    const dz = q.y - p.y;
    const segLen = Math.hypot(ds, dz);
    if (segLen < 1e-9) continue;
    const ns = dz / segLen;
    const nz = -ds / segLen;
    const ax0 = p0.x + p.x * n0.x;
    const ay0 = p0.y + p.x * n0.y;
    const ax1 = p0.x + q.x * n0.x;
    const ay1 = p0.y + q.x * n0.y;
    const bx0 = p1.x + p.x * n1.x;
    const by0 = p1.y + p.x * n1.y;
    const bx1 = p1.x + q.x * n1.x;
    const by1 = p1.y + q.x * n1.y;
    push(
      b,
      [ax0, ay0, p.y, ax1, ay1, q.y, bx1, by1, q.y, bx0, by0, p.y],
      [ns * nMid.x, ns * nMid.y, nz],
      [0, 1, 2, 0, 2, 3],
    );
  }
}

function extrudeBeamProfile(b: SolidBatch, beam: Beam, type: BeamType, z0: number, z1: number): void {
  const ring = beamProfileRingSZ(beam, type, z0, z1);
  if (ring.length < 3) return;
  const arc = beamArc(beam);
  if (arc) {
    const steps = Math.max(8, Math.min(72, Math.ceil(Math.abs(arc.sweep) / (Math.PI / 18))));
    const pts: Array<{ pt: Vec2; u: Vec2; n: Vec2 }> = [];
    for (let i = 0; i <= steps; i++) {
      const t = (arc.length * i) / steps;
      const pt = arcPointAt(arc, t, 0);
      const u = arcTangentAt(arc, t);
      pts.push({ pt, u, n: { x: -u.y, y: u.x } });
    }
    const s0 = pts[0]!;
    const sN = pts[pts.length - 1]!;
    emitFace(b, [[ring]], (s, z) => [s0.pt.x + s * s0.n.x, s0.pt.y + s * s0.n.y, z], [-s0.u.x, -s0.u.y, 0]);
    emitFace(b, [[ring]], (s, z) => [sN.pt.x + s * sN.n.x, sN.pt.y + s * sN.n.y, z], [sN.u.x, sN.u.y, 0]);
    for (let i = 0; i < steps; i++) {
      const cur = pts[i]!;
      const nxt = pts[i + 1]!;
      const cdx = nxt.pt.x - cur.pt.x;
      const cdy = nxt.pt.y - cur.pt.y;
      const clen = Math.hypot(cdx, cdy);
      const nMid = clen > 1e-9 ? { x: -cdy / clen, y: cdx / clen } : cur.n;
      emitBeamSegment(b, ring, cur.pt, cur.n, nxt.pt, nxt.n, nMid);
    }
    return;
  }
  const dx = beam.b.x - beam.a.x;
  const dy = beam.b.y - beam.a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const ux = dx / len;
  const uy = dy / len;
  const n: Vec2 = { x: -uy, y: ux };
  emitFace(b, [[ring]], (s, z) => [beam.a.x + s * n.x, beam.a.y + s * n.y, z], [-ux, -uy, 0]);
  emitFace(b, [[ring]], (s, z) => [beam.b.x + s * n.x, beam.b.y + s * n.y, z], [ux, uy, 0]);
  emitBeamSegment(b, ring, beam.a, n, beam.b, n, n);
}

function batchOf(byMat: Map<string, SolidBatch>, m: Id, cat: GraphicsCategory): SolidBatch {
  const key = `${m}:${cat}`;
  let b = byMat.get(key);
  if (!b) {
    b = { materialId: m, category: cat, positions: [], normals: [], indices: [], ids: [] };
    byMat.set(key, b);
  }
  return b;
}

/** Emite uma face quadrilateral plana `p0→p1→p2→p3` com normal voltada para `hint` (sentido anti-horário em relação a ela). */
function emitQuad(b: SolidBatch, p0: number[], p1: number[], p2: number[], p3: number[], hint: [number, number, number]): void {
  const ux = p1[0]! - p0[0]!;
  const uy = p1[1]! - p0[1]!;
  const uz = p1[2]! - p0[2]!;
  const vx = p2[0]! - p0[0]!;
  const vy = p2[1]! - p0[1]!;
  const vz = p2[2]! - p0[2]!;
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const nl = Math.hypot(nx, ny, nz);
  if (!(nl > 1e-12)) return;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  const flip = nx * hint[0] + ny * hint[1] + nz * hint[2] < 0;
  const n: [number, number, number] = [nx, ny, nz];
  const verts = [...p0, ...p1, ...p2, ...p3];
  const tris = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
  push(b, verts, n, tris);
}

/** Tampas superior e inferior de um prisma/frustum a partir dos anéis (base e topo) com a mesma ordem de vértices. */
function emitLids(b: SolidBatch, base: readonly Vec2[], top: readonly Vec2[], z0: number, z1: number): void {
  const bottom = base.map((p) => ({ x: p.x, y: p.y }));
  const upper = top.map((p) => ({ x: p.x, y: p.y }));
  emitFace(b, [[bottom]], (u, v) => [u, v, z0], [0, 0, -1]);
  emitFace(b, [[upper]], (u, v) => [u, v, z1], [0, 0, 1]);
}

/** Frustum de base `base` (z0) para topo `top` (z1), com laterais retas (tronco de pirâmide). */
function emitFrustum(b: SolidBatch, base: readonly Vec2[], top: readonly Vec2[], z0: number, z1: number): void {
  if (base.length < 3 || top.length !== base.length) return;
  const cBase = base.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }), { x: 0, y: 0 });
  cBase.x /= base.length;
  cBase.y /= base.length;
  emitLids(b, base, top, z0, z1);
  for (let i = 0; i < base.length; i++) {
    const j = (i + 1) % base.length;
    const p = base[i]!;
    const q = base[j]!;
    const r = top[j]!;
    const s = top[i]!;
    const mx = (p.x + q.x + r.x + s.x) / 4 - cBase.x;
    const my = (p.y + q.y + r.y + s.y) / 4 - cBase.y;
    emitQuad(b, [p.x, p.y, z0], [q.x, q.y, z0], [r.x, r.y, z1], [s.x, s.y, z1], [mx, my, 0]);
  }
}

/** Cilindro vertical fechado (estaca) centrado em (cx,cy), raio `r`, de z0 a z1. */
function emitCylinder(b: SolidBatch, cx: number, cy: number, r: number, z0: number, z1: number, segs = 28): void {
  if (!(r > 1e-6) || !(z1 - z0 > 1e-6)) return;
  const ring: Vec2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (2 * Math.PI * i) / segs;
    ring.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  extrudePolygon(b, [ring], z0, z1);
}

function emitFootingSolid(b: SolidBatch, p: Project, f: Footing, type: FootingType): void {
  const dims = footingShapeDims(type);
  const span = footingElevationSpan(p, f, type);
  if (dims.shape === 'piramidal') {
    const base = footingCenteredRectWorld(f, dims.width, dims.length);
    const top = footingCenteredRectWorld(f, dims.topWidth, dims.topLength);
    if (dims.baseHeight > 1e-6) {
      extrudePolygon(b, [base.map((p) => ({ x: p.x, y: p.y }))], span.z0, span.z0 + dims.baseHeight);
      emitFrustum(b, base, top, span.z0 + dims.baseHeight, span.z1);
    } else {
      emitFrustum(b, base, top, span.z0, span.z1);
    }
    return;
  }
  extrudePolygon(b, [footingPolygon(f, type)], span.z0, span.z1);
}

/**
 * Constrói os sólidos 3D dos elementos estruturais (pilares, vigas e sapatas) do nível. A categoria de cada peça vem de
 * `categoriaDoElemento` (uma regra só, no modelo): pilar, viga e sapata têm categoria própria e não acompanham a parede
 * nem a laje no "Ocultar categoria" (adendo 2 do ADR 0060). Ocultar por elemento continua sendo o filtro `oculto`.
 */
export function buildStructuralSolids(
  p: Project,
  levelId: Id,
  oculto?: (id: Id) => boolean,
): SolidBatch[] {
  const byMat = new Map<string, SolidBatch>();

  // Pilares: extrusão de z0 a z1.
  for (const rc of resolveColumnsOnLevel(p, levelId)) {
    const c = rc.column;
    if (oculto?.(c.id)) continue;
    const type = findColumnType(p, c.typeId);
    const span = { z0: rc.z0, z1: rc.z1 };
    const poly = columnPolygon(c, type);
    const cat = categoriaDoElemento(c, p);
    if (!cat) continue;
    const b = batchOf(byMat, type.materialId, cat);
    ofElement(b, c.id, () => {
      extrudePolygon(b, [poly], span.z0, span.z1);
    });
  }

  // Vigas: extrusão horizontal da seção transversal (retangular, T ou perfil I/W) de a até b.
  for (const b of beamsOnLevel(p, levelId)) {
    if (oculto?.(b.id)) continue;
    const type = findBeamType(p, b.typeId);
    const span = beamElevationSpan(p, b, type);
    const cat = categoriaDoElemento(b, p);
    if (!cat) continue;
    const batch = batchOf(byMat, type.materialId, cat);
    ofElement(batch, b.id, () => {
      extrudeBeamProfile(batch, b, type, span.z0, span.z1);
    });
  }

  // Sapatas/blocos: prisma retangular, tronco piramidal ou bloco com estacas cilíndricas abaixo da base.
  for (const f of footingsOnLevel(p, levelId)) {
    if (oculto?.(f.id)) continue;
    const type = findFootingType(p, f.typeId);
    const span = footingElevationSpan(p, f, type);
    const cat = categoriaDoElemento(f, p);
    if (!cat) continue;
    const batch = batchOf(byMat, type.materialId, cat);
    ofElement(batch, f.id, () => {
      emitFootingSolid(batch, p, f, type);
    });
    if (type.shape === 'blocoEstaca' && Array.isArray(type.piles)) {
      for (const pile of type.piles) {
        if (!(pile.trechoAbaixoM > 0)) continue;
        const pileType = findPileType(p, pile.pileTypeId);
        const batchPile = batchOf(byMat, pileType.materialId, cat);
        const center = footingPileWorld(f, pile);
        ofElement(batchPile, f.id, () => {
          const topoEstaca = span.z0 + Math.min(span.thickness, Math.max(0, pile.penetracaoM));
          emitCylinder(batchPile, center.x, center.y, pileType.radiusM, span.z0 - pile.trechoAbaixoM, topoEstaca);
        });
      }
    }
  }

  // Estacas isoladas: cilindro do topo à ponta.
  for (const pile of pilesOnLevel(p, levelId)) {
    if (oculto?.(pile.id)) continue;
    const type = findPileType(p, pile.typeId);
    if (!(type.radiusM > 0)) continue;
    const span = pileElevationSpan(p, pile);
    if (!(span.length > 1e-6)) continue;
    const cat = categoriaDoElemento(pile, p);
    if (!cat) continue;
    const batch = batchOf(byMat, type.materialId, cat);
    ofElement(batch, pile.id, () => {
      emitCylinder(batch, pile.at.x, pile.at.y, type.radiusM, span.z0, span.z1);
    });
  }

  return [...byMat.values()];
}
