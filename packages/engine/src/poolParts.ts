import { difference, intersection, union, type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import {
  poolFrame,
  poolInfiniteSides,
  poolInternalGeom,
  poolLevels,
  poolLocalRect,
  poolOppositeSide,
  poolOutline,
  poolPolygon,
  poolResolved,
  poolSideStrip,
  poolSpasOf,
  poolTroughOf,
  poolTypeOf,
  poolWaterPolygon,
  poolWaterSurface,
  type HatchKind,
  type Id,
  type Pool,
  type PoolBox,
  type PoolFrame,
  type PoolInternal,
  type PoolSide,
  type PoolType,
  type Project,
} from '@hestia/model';

/**
 * Peças sólidas da piscina: a MESMA descrição alimenta o 3D, o corte e a elevação. Cada peça é um prisma vertical sobre
 * um contorno em planta, entre `z0` e `z1` (com topo inclinado quando há `top`). Cotas absolutas, em metros.
 */
export type PoolPartKind = 'floor' | 'wall' | 'edge' | 'water' | 'internal' | 'trough' | 'lip';

export interface PoolPart {
  poolId: Id;
  kind: PoolPartKind;
  materialId: Id;
  poly: MultiPolygon;
  z0: number;
  z1: number;
  /** Cota do topo em cada ponto (fundo inclinado); sem valor o topo é plano em `z1`. */
  top?: (v: Vec2) => number;
  /** No corte o topo da parede vai até aqui (a capa da borda é desenhada junto); ausente = `z1`. */
  sectionZ1?: number;
  /** Hachura própria do corte: água, ou concreto armado da estrutura quando o revestimento não tem hachura. */
  hatch?: HatchKind;
  /** Elemento interno de origem, quando é peça de um deles. */
  internalId?: string;
}

/** Espessura da capa da borda (m): o revestimento da borda aparece no topo da parede. */
export const POOL_COPING = 0.04;
/** Quanto a mureta transbordante fica abaixo da água (m). */
export const POOL_WEIR_BELOW = 0.02;

const ringPoly = (r: Ring): MultiPolygon => [[r]];
const nonEmpty = (m: MultiPolygon): boolean => m.length > 0 && m.some((p) => (p[0]?.length ?? 0) >= 3);

/** Coordenadas (u ao longo do lado, v para fora do contorno externo) como retângulo local. */
function outwardRect(f: PoolFrame, side: PoolSide, u0: number, u1: number, v0: number, v1: number): Ring {
  const O = f.outer;
  if (side === 'near') return poolLocalRect(f, u0, u1, O.y0 - v1, O.y0 - v0);
  if (side === 'far') return poolLocalRect(f, u0, u1, O.y1 + v0, O.y1 + v1);
  if (side === 'left') return poolLocalRect(f, O.x0 - v1, O.x0 - v0, u0, u1);
  return poolLocalRect(f, O.x1 + v0, O.x1 + v1, u0, u1);
}

const spanOf = (O: PoolBox, side: PoolSide): [number, number] => (side === 'near' || side === 'far' ? [O.x0, O.x1] : [O.y0, O.y1]);

/** Peças da calha de um lado infinito: fundo, mureta externa e as duas cabeceiras (planta em anéis do mundo). */
export function poolTroughRings(f: PoolFrame, side: PoolSide, trough: { width: number }, bt: number): { floor: Ring; lip: Ring; ends: Ring[]; tray: Ring } {
  const [u0, u1] = spanOf(f.outer, side);
  const tw = trough.width;
  return {
    tray: outwardRect(f, side, u0, u1, 0, tw + bt),
    floor: outwardRect(f, side, u0, u1, 0, tw),
    lip: outwardRect(f, side, u0, u1, tw, tw + bt),
    ends: [outwardRect(f, side, u0, u0 + bt, 0, tw), outwardRect(f, side, u1 - bt, u1, 0, tw)],
  };
}

/** Pontos da planta do spa que o hospedeiro cobre (para a capa da borda da piscina não passar por baixo dele). */
function spaCover(p: Project, pool: Pool): MultiPolygon {
  const spas = poolSpasOf(p, pool.id);
  return spas.length === 0 ? [] : union(...spas.map((s) => poolPolygon(s, poolTypeOf(p.poolTypes, s.typeId))));
}

/** Todas as peças da piscina, na ordem de construção (fundo, paredes, borda, água, internos, calha, base). */
export function poolParts(p: Project, source: Pool): PoolPart[] {
  const pool = poolResolved(p, source);
  const type = poolTypeOf(p.poolTypes, pool.typeId);
  const f = poolFrame(pool, type);
  if (!f) return [];
  const outline = poolPolygon(pool, type);
  const outer = poolOutline(pool, type);
  const inner = poolWaterPolygon(pool, type);
  const lv = poolLevels(p, pool, type);
  const out: PoolPart[] = [];
  const id = pool.id;
  // A caixa cortada mostra o corpo estrutural: o revestimento (cerâmica, vinil) não tem hachura, então vale a de concreto armado.
  const estrutural = new Set<PoolPartKind>(['floor', 'wall', 'edge', 'lip', 'trough', 'internal']);
  const add = (part: Omit<PoolPart, 'poolId'>): void => {
    const h = p.materials[part.materialId]?.hatch;
    const hatch = part.hatch ?? (estrutural.has(part.kind) && (h === undefined || h === 'none') ? 'rcConcrete' : undefined);
    if (nonEmpty(part.poly) && (part.z1 - part.z0 > 1e-6 || part.top)) out.push({ poolId: id, ...part, ...(hatch ? { hatch } : {}) });
  };
  const waterMat = type.waterMaterialId ?? 'mat_agua';
  const maxDepth = Math.max(0.05, lv.waterTop - lv.bottom);

  // Fundo com espessura sob todo o contorno externo.
  add({ kind: 'floor', materialId: type.floorMaterialId, poly: outline, z0: lv.floorBottom, z1: lv.bottom });

  // Paredes: faixa entre o contorno externo e a água; as faixas baixas (borda infinita e mureta do spa) têm topo menor.
  const band: MultiPolygon = inner.length > 0 ? [[outer, ...inner.map((q) => q[0] ?? [])]] : outline;
  const low: Array<{ ring: Ring }> = [];
  for (const side of poolInfiniteSides(pool)) low.push({ ring: poolSideStrip(f, f.water, f.outer, side) });
  if (pool.spaLink && pool.spaLink.overflow !== false) low.push({ ring: poolSideStrip(f, f.water, f.outer, poolOppositeSide(pool.spaLink.side)) });
  const lowPoly: MultiPolygon = low.length > 0 ? union(...low.map((l) => ringPoly(l.ring))) : [];
  const high = low.length > 0 ? difference(band, lowPoly) : band;
  const cap = Math.min(POOL_COPING, (lv.edgeTop - lv.bottom) / 2);
  add({ kind: 'wall', materialId: type.wallMaterialId, poly: high, z0: lv.bottom, z1: lv.edgeTop - cap, sectionZ1: lv.edgeTop });
  const spas = spaCover(p, pool);
  add({ kind: 'edge', materialId: type.edgeMaterialId, poly: spas.length > 0 ? difference(high, spas) : high, z0: lv.edgeTop - cap, z1: lv.edgeTop });
  if (low.length > 0) {
    const lowTop = lv.waterTop - POOL_WEIR_BELOW;
    const lowBand = difference(band, high);
    add({ kind: 'wall', materialId: type.wallMaterialId, poly: lowBand, z0: lv.bottom, z1: lowTop - cap, sectionZ1: lowTop });
    add({ kind: 'edge', materialId: type.edgeMaterialId, poly: lowBand, z0: lowTop - cap, z1: lowTop });
  }

  // Elementos internos (sólidos dentro da água, do fundo até a cota do piso de cada um).
  for (const internal of pool.internals ?? type.defaultInternals ?? []) internalParts(internal, f, inner, lv, type, maxDepth, add);

  // Água: o corpo inteiro até o nível d'água (a superfície passa por cima da mureta dos lados infinitos).
  const surface = poolWaterSurface(pool, type);
  add({ kind: 'water', materialId: waterMat, poly: surface, z0: lv.bottom, z1: lv.waterTop, hatch: 'water' });

  // Calha dos lados infinitos: canal externo mais baixo, com mureta externa e cabeceiras.
  const tr = poolTroughOf(pool);
  const floorZ = lv.waterTop - tr.drop;
  const lipTop = lv.waterTop - POOL_WEIR_BELOW;
  const bt = type.boxThickness;
  for (const side of poolInfiniteSides(pool)) {
    const r = poolTroughRings(f, side, tr, bt);
    add({ kind: 'trough', materialId: type.floorMaterialId, poly: ringPoly(r.tray), z0: floorZ - bt, z1: floorZ });
    // A mureta externa da calha é parede da própria caixa: desce até o fundo dela (o terreno é que se ajusta, sem enchimento).
    add({ kind: 'lip', materialId: type.wallMaterialId, poly: ringPoly(r.lip), z0: lv.floorBottom, z1: lipTop });
    for (const e of r.ends) add({ kind: 'lip', materialId: type.wallMaterialId, poly: ringPoly(e), z0: lv.floorBottom, z1: lipTop });
  }

  return out;
}

/** Peças de um elemento interno: degraus contínuos, prainha, banco e fundo inclinado. */
function internalParts(
  internal: PoolInternal,
  f: PoolFrame,
  water: MultiPolygon,
  lv: { waterTop: number; bottom: number },
  type: PoolType,
  maxDepth: number,
  add: (part: Omit<PoolPart, 'poolId'>) => void,
): void {
  const g = poolInternalGeom(f, water, internal);
  const mat = type.floorMaterialId;
  const clampDepth = (d: number | undefined, def: number): number => Math.min(maxDepth - 0.02, Math.max(0.03, d ?? def));
  const tag = { internalId: internal.id };
  switch (internal.kind) {
    case 'steps': {
      const riser = Math.max(0.03, internal.depth ?? maxDepth / (g.count + 1));
      for (let k = 1; k <= g.count; k++) {
        const topK = lv.waterTop - k * riser;
        if (topK <= lv.bottom + 0.02) break;
        const slab = g.slice((k - 1) * g.tread, Math.min(g.reach, k * g.tread));
        add({ kind: 'internal', materialId: mat, poly: intersect(water, slab), z0: lv.bottom, z1: topK, ...tag });
      }
      break;
    }
    case 'beach':
    case 'bench': {
      const d = clampDepth(internal.depth, internal.kind === 'beach' ? 0.3 : 0.35);
      add({ kind: 'internal', materialId: mat, poly: g.footprint, z0: lv.bottom, z1: lv.waterTop - d, ...tag });
      break;
    }
    case 'slope': {
      const shallow = clampDepth(internal.depth, maxDepth * 0.5);
      const deep = Math.min(maxDepth, Math.max(shallow, internal.deepDepth ?? maxDepth));
      const run = Math.max(0.3, g.length);
      const top = (v: Vec2): number => lv.waterTop - (shallow + (deep - shallow) * Math.min(1, Math.max(0, g.fromWall(v) / run)));
      add({ kind: 'internal', materialId: mat, poly: g.footprint, z0: lv.bottom, z1: lv.waterTop - shallow, top, ...tag });
      if (deep < maxDepth - 0.01 && run < g.reach - 1e-3) {
        add({ kind: 'internal', materialId: mat, poly: intersect(water, g.slice(run, g.reach)), z0: lv.bottom, z1: lv.waterTop - deep, ...tag });
      }
      break;
    }
  }
}

function intersect(a: MultiPolygon, ring: Ring): MultiPolygon {
  return intersection(a, ringPoly(ring));
}
