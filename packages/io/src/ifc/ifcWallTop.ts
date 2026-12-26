/**
 * Topo de parede com perfil (anexada ao telhado, ao piso ou editada à mão): a pegada exata da junção é triangulada até
 * o perfil resolvido, trecho a trecho ao longo do eixo. A vista ReferenceView_V1.2 não admite `IfcBooleanClippingResult`
 * nem `IfcFacetedBrep`, então o sólido recortado sai em `IfcTriangulatedFaceSet` com o MESMO volume (topo pelo perfil,
 * fundo plano e laterais verticais).
 *
 * Cada trecho do perfil é linear em `t` (posição ao longo do eixo da parede), então a malha é exata: o topo é fatiado nos
 * vértices do perfil e triangulado por orelhas em cada intervalo; as laterais são divididas nos mesmos pontos.
 */
import type { IfcCtx, IfcStorey } from './ifcCtx.ts';
import { wallAxis } from './ifcExterior.ts';
import { brepDeTriangulos, normalizePolygon, triangulatePolygon2D, type P3 } from './ifcSolids.ts';
import type { IfcPoint, IfcPolygon, IfcWallGeo } from './ifcTypes.ts';
import { profileHeightAt, type Wall } from '@hestia/model';

const EPS = 1e-9;

/** Trecho do topo: de `a` a `b` ao longo do eixo, com a altura (acima da base) em cada ponta. */
interface TopSpan {
  a: number;
  b: number;
  ha: number;
  hb: number;
}

/** Trechos do perfil entre `tMin` e `tMax` (os vértices dentro do trecho e as pontas já na altura dele). Degrau não gera trecho. */
function spansOf(profile: ReadonlyArray<{ t: number; h: number }>, tMin: number, tMax: number): TopSpan[] {
  const inner = profile.filter((q) => q.t > tMin + EPS && q.t < tMax - EPS);
  const pts = [{ t: tMin, h: profileHeightAt([...profile], tMin) }, ...inner, { t: tMax, h: profileHeightAt([...profile], tMax) }];
  const out: TopSpan[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [p, q] = [pts[i]!, pts[i + 1]!];
    if (q.t - p.t > EPS) out.push({ a: p.t, b: q.t, ha: p.h, hb: q.h });
  }
  return out;
}

/** Recorta um polígono convexo em planta pela faixa `t0 <= t <= t1` (Sutherland-Hodgman). */
function clipByT(poly: readonly IfcPoint[], t0: number, t1: number, tOf: (p: IfcPoint) => number): IfcPoint[] {
  const clip = (pts: readonly IfcPoint[], keep: (t: number) => boolean, boundary: number): IfcPoint[] => {
    const out: IfcPoint[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const ta = tOf(a);
      const tb = tOf(b);
      const ka = keep(ta);
      const kb = keep(tb);
      if (ka) out.push(a);
      if (ka !== kb) {
        const f = (tb - ta) === 0 ? 0 : (boundary - ta) / (tb - ta);
        out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
      }
    }
    return out;
  };
  return clip(clip(poly, (t) => t >= t0 - EPS, t0), (t) => t <= t1 + EPS, t1);
}

/** Triângulos de uma malha sólida recortada pelo perfil: topo fatiado por `t`, fundo plano e laterais divididas. */
function clippedSolidTris(
  poly: IfcPolygon,
  profile: ReadonlyArray<{ t: number; h: number }>,
  tOf: (p: IfcPoint) => number,
  z0: number,
): Array<[P3, P3, P3]> {
  const rings = normalizePolygon(poly);
  const outer = rings[0];
  if (!outer) return [];
  const ts: number[] = [];
  for (const r of rings) for (const p of r) ts.push(tOf(p));
  for (const q of profile) ts.push(q.t);
  ts.sort((a, b) => a - b);
  const cuts: number[] = [];
  for (const t of ts) if (cuts.length === 0 || Math.abs(t - cuts[cuts.length - 1]!) > EPS) cuts.push(t);
  const topZ = (p: IfcPoint): number => z0 + profileHeightAt([...profile], tOf(p));
  const tris: Array<[P3, P3, P3]> = [];
  for (const [a, b, c] of triangulatePolygon2D(rings)) {
    for (let k = 0; k + 1 < cuts.length; k++) {
      const part = clipByT([a, b, c], cuts[k]!, cuts[k + 1]!, tOf);
      if (part.length < 3) continue;
      for (let i = 1; i + 1 < part.length; i++) {
        const p = part[0]!, q = part[i]!, r = part[i + 1]!;
        tris.push(
          [{ x: p.x, y: p.y, z: topZ(p) }, { x: q.x, y: q.y, z: topZ(q) }, { x: r.x, y: r.y, z: topZ(r) }],
          [{ x: p.x, y: p.y, z: z0 }, { x: r.x, y: r.y, z: z0 }, { x: q.x, y: q.y, z: z0 }],
        );
      }
    }
  }
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const ta = tOf(a);
      const tb = tOf(b);
      const inner = cuts.filter((t) => t > Math.min(ta, tb) + EPS && t < Math.max(ta, tb) - EPS);
      const pts: Array<{ p: IfcPoint; t: number }> = [{ p: a, t: ta }];
      for (const t of inner) {
        const f = (t - ta) / (tb - ta);
        pts.push({ p: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, t });
      }
      pts.push({ p: b, t: tb });
      for (let j = 0; j + 1 < pts.length; j++) {
        const p = pts[j]!;
        const q = pts[j + 1]!;
        const pTop: P3 = { x: p.p.x, y: p.p.y, z: z0 + profileHeightAt([...profile], p.t) };
        const pBot: P3 = { x: p.p.x, y: p.p.y, z: z0 };
        const qTop: P3 = { x: q.p.x, y: q.p.y, z: z0 + profileHeightAt([...profile], q.t) };
        const qBot: P3 = { x: q.p.x, y: q.p.y, z: z0 };
        tris.push([pTop, pBot, qBot], [pTop, qBot, qTop]);
      }
    }
  }
  return tris;
}

/**
 * Sólidos da parede com o topo recortado pelo perfil resolvido (`g.topProfile`), um por pegada. `extrude` escreve o prisma
 * da pegada até a altura máxima. Devolve `null` quando a parede não tem perfil ou eixo. `clipped` é falso quando o topo é
 * plano (nada a recortar): a representação é então `SweptSolid`. Havendo recorte em alguma pegada, todas saem como malha
 * triangulada (`Tessellation`), sem misturar representações.
 */
export function wallTopClipSolids(
  c: IfcCtx,
  st: IfcStorey,
  wall: Wall,
  g: IfcWallGeo,
  extrude: (footprint: IfcPolygon) => number,
): { solids: number[]; clipped: boolean } | null {
  const profile = g.topProfile;
  const u = wallAxis(wall);
  if (!u || !profile || profile.length < 2 || g.footprints.length === 0) return null;
  const z0 = g.baseZ - st.elev;
  const tOf = (p: IfcPoint): number => (p.x - wall.a.x) * u.x + (p.y - wall.a.y) * u.y;
  const parts = g.footprints.map((footprint) => {
    let tMin = Infinity;
    let tMax = -Infinity;
    for (const ring of footprint) {
      for (const v of ring) {
        tMin = Math.min(tMin, tOf(v));
        tMax = Math.max(tMax, tOf(v));
      }
    }
    const all = spansOf(profile, tMin, tMax);
    const spans = all.filter((s) => !(Math.abs(s.ha - g.height) < EPS && Math.abs(s.hb - g.height) < EPS));
    return { footprint, spans };
  });
  const clipped = parts.some((p) => p.spans.length > 0);
  const solids = parts.map(({ footprint }) => {
    if (!clipped) return extrude(footprint);
    const tris = clippedSolidTris(footprint, profile, tOf, z0);
    return brepDeTriangulos(c.w, tris);
  });
  return { solids, clipped };
}
