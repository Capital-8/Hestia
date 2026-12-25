/**
 * Topo de parede com perfil (anexada ao telhado, ao piso ou editada à mão): a pegada exata da junção extrudada até a
 * altura máxima e recortada, trecho a trecho do perfil, por um semiespaço sobre o plano do topo
 * (`IfcBooleanClippingResult` DIFFERENCE + `IfcPolygonalBoundedHalfSpace`, representação `Clipping`).
 *
 * É o modo como os programas BIM escrevem uma parede anexada ao telhado: sem o recorte, o oitão sobe até o ponto mais
 * alto e atravessa o telhado dos dois lados. Cada trecho do perfil vira um plano que contém a horizontal perpendicular
 * ao eixo, e o semiespaço é limitado ao trecho (as pontas se estendem para fora da parede, sem deixar sobra).
 */
import type { IfcCtx, IfcStorey } from './ifcCtx.ts';
import { outwardNormal, wallAxis } from './ifcExterior.ts';
import { axis3, direction } from './ifcSolids.ts';
import { en, list, num, ref } from './ifcStep.ts';
import type { IfcPolygon, IfcWallGeo } from './ifcTypes.ts';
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

/** Semiespaço (material acima do plano do trecho) limitado ao trecho em planta, no sistema da colocação do pavimento. */
function topHalfSpace(c: IfcCtx, span: TopSpan, ends: { first: boolean; last: boolean }, geo: { ax: number; ay: number; ux: number; uy: number; nx: number; ny: number; z0: number; reach: number }): number {
  const slope = (span.hb - span.ha) / (span.b - span.a);
  const norm = Math.hypot(slope, 1);
  const point = c.w.add('IFCCARTESIANPOINT', [list([num(geo.ax + geo.ux * span.a), num(geo.ay + geo.uy * span.a), num(geo.z0 + span.ha)])]);
  // Normal para cima e para o lado do declive; a referência segue o trecho. O material fica para onde a normal aponta.
  const place = c.w.add('IFCAXIS2PLACEMENT3D', [
    ref(point),
    ref(direction(c.w, (-slope * geo.ux) / norm, (-slope * geo.uy) / norm, 1 / norm)),
    ref(direction(c.w, geo.ux / Math.hypot(1, slope), geo.uy / Math.hypot(1, slope), slope / Math.hypot(1, slope))),
  ]);
  const plane = c.w.add('IFCPLANE', [ref(place)]);
  const lo = ends.first ? span.a - geo.reach : span.a;
  const hi = ends.last ? span.b + geo.reach : span.b;
  const corner = (t: number, side: number): number =>
    c.w.add('IFCCARTESIANPOINT', [list([num(geo.ax + geo.ux * t + geo.nx * side * geo.reach), num(geo.ay + geo.uy * t + geo.ny * side * geo.reach)])]);
  const first = corner(lo, 1);
  const boundary = c.w.add('IFCPOLYLINE', [list([ref(first), ref(corner(hi, 1)), ref(corner(hi, -1)), ref(corner(lo, -1)), ref(first)])]);
  return c.w.add('IFCPOLYGONALBOUNDEDHALFSPACE', [ref(plane), '.F.', ref(axis3(c.w, [0, 0, 0])), ref(boundary)]);
}

/**
 * Sólidos da parede com o topo recortado pelo perfil resolvido (`g.topProfile`), um por pegada. `extrude` escreve o prisma
 * da pegada até a altura máxima. Devolve `null` quando a parede não tem perfil ou eixo. `clipped` é falso quando o topo é
 * plano (nada a recortar): a representação é então `SweptSolid`, pois `Clipping` só aceita resultado booleano. Havendo
 * recorte em alguma pegada, todas saem recortadas (nas planas, o plano coincide com o topo), sem misturar os dois.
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
  const n = outwardNormal(wall, u);
  const z0 = g.baseZ - st.elev;
  const parts = g.footprints.map((footprint) => {
    let tMin = Infinity;
    let tMax = -Infinity;
    let reach = 0;
    for (const ring of footprint) {
      for (const v of ring) {
        tMin = Math.min(tMin, (v.x - wall.a.x) * u.x + (v.y - wall.a.y) * u.y);
        tMax = Math.max(tMax, (v.x - wall.a.x) * u.x + (v.y - wall.a.y) * u.y);
        reach = Math.max(reach, Math.abs((v.x - wall.a.x) * n.x + (v.y - wall.a.y) * n.y));
      }
    }
    // Os planos são recortados nas pontas e nas faces com folga, para não sobrar fiapo de material nas juntas.
    const all = spansOf(profile, tMin, tMax);
    const spans = all.filter((s) => !(Math.abs(s.ha - g.height) < EPS && Math.abs(s.hb - g.height) < EPS));
    return { footprint, all, spans, reach };
  });
  const clipped = parts.some((p) => p.spans.length > 0);
  const solids = parts.map(({ footprint, all, spans: own, reach }) => {
    const solid = extrude(footprint);
    if (!clipped) return solid;
    const spans = own.length > 0 ? own : all;
    const geo = { ax: wall.a.x, ay: wall.a.y, ux: u.x, uy: u.y, nx: n.x, ny: n.y, z0, reach: reach + 1 };
    return spans.reduce((body, span) => {
      const half = topHalfSpace(c, span, { first: span === all[0], last: span === all[all.length - 1] }, geo);
      return c.w.add('IFCBOOLEANCLIPPINGRESULT', [en('DIFFERENCE'), ref(body), ref(half)]);
    }, solid);
  });
  return { solids, clipped };
}
